import {
  getDoc,
  getDocs,
  doc,
  collection,
  query,
  where,
  Timestamp,
  DocumentSnapshot,
} from "firebase/firestore";
import { db, COLLECTIONS } from "@/backend/main/src/config/firebase";
import * as conversationService from "@/backend/main/src/services/conversationService";
import { Message } from "@/backend/main/src/models/Message";
import { Conversation } from "@/backend/main/src/models/Conversation";
import { PublicProfile } from "@/backend/main/src/models/PublicProfile";
import {
  MessageViewModel,
  ConversationViewModel,
  ConversationListItem,
  ConversationPeer,
} from "@/types/message";

/**
 * Message Repository
 *
 * Responsible for transforming database models (with DocumentReferences)
 * from backend services into UI-ready ViewModels.
 *
 * This repository acts as an adapter between the Firestore backend layer
 * and the UI layer, ensuring no Firestore types leak into the UI.
 */

/**
 * Sends a message and returns it in UI format
 */
export async function sendMessage(
  conversationId: string,
  senderId: string,
  text: string,
  messageId: string,
): Promise<MessageViewModel> {
  try {
    // 1. Send message using backend service
    const message = await conversationService.sendMessage(
      conversationId,
      senderId,
      text,
      messageId,
    );

    // Avoid a post-write profile read that could make a committed message look
    // failed. Sender presentation already comes from the conversation record.
    return transformMessageToUI(message);
  } catch (error) {
    console.error("Error sending message:", error);
    throw error;
  }
}

export const createMessageId = (conversationId: string): string =>
  conversationService.createMessageId(conversationId);

export interface MessagePageViewModel {
  messages: MessageViewModel[];
  cursor?: DocumentSnapshot;
  hasMore: boolean;
}

export async function getOlderMessagePage(
  conversationId: string,
  cursor: DocumentSnapshot,
  pageSize: number = 50,
): Promise<MessagePageViewModel> {
  const page = await conversationService.getMessagePage(conversationId, pageSize, cursor);
  return {
    messages: page.messages.map(transformMessageToUI),
    cursor: page.oldestDocument,
    hasMore: page.hasMore,
  };
}

/**
 * Finds or creates a conversation and returns the ID
 */
export async function findOrCreateConversation(
  userId1: string,
  userId2: string
): Promise<string> {
  return conversationService.findOrCreateConversation(userId1, userId2);
}

/**
 * Updates read status for a conversation
 */
export async function updateReadStatus(
  conversationId: string,
  userId: string
): Promise<void> {
  return conversationService.updateReadStatus(conversationId, userId);
}

/**
 * Sets typing status for a conversation
 */
export async function setTypingStatus(
  conversationId: string,
  userId: string,
  isTyping: boolean
): Promise<void> {
  return conversationService.setTypingStatus(
    conversationId,
    userId,
    isTyping
  );
}

/**
 * Subscribes to conversations for a user
 * Transforms the data before calling the callback
 */
export function subscribeToConversations(
  userId: string,
  onUpdate: (conversations: ConversationViewModel[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;
  let sequence = 0;
  const unsubscribe = conversationService.getConversations(
    userId,
    async (conversations) => {
      const currentSequence = ++sequence;
      try {
        // Transform all conversations to UI format
        const uiConversations = await Promise.all(
          conversations.map((conv) =>
            transformConversationToUI(conv, userId)
          )
        );

        if (active && currentSequence === sequence) onUpdate(uiConversations);
      } catch (error) {
        console.error("Error transforming conversations:", error);
        if (active && currentSequence === sequence) {
          onError?.(toError(error));
        }
      }
    },
    (error) => {
      if (active) onError?.(error);
    },
  );
  return () => {
    active = false;
    sequence += 1;
    unsubscribe();
  };
}

/**
 * Gets conversations as a list optimized for list views
 */
export function subscribeToConversationsList(
  userId: string,
  onUpdate: (conversations: ConversationListItem[]) => void,
  onError?: (error: Error) => void,
): () => void {
  let active = true;
  let sequence = 0;
  const unsubscribe = conversationService.getConversations(
    userId,
    async (conversations) => {
      const currentSequence = ++sequence;
      try {
        // Opening a chat creates its canonical conversation, but only a
        // conversation containing a message belongs in either person's inbox.
        const resolvedItems = await Promise.all(
          conversations.map((conv) => transformToListItem(conv, userId))
        );
        const listItems = resolvedItems.filter((item): item is ConversationListItem => item !== null);

        // Sort by most recent
        listItems.sort(
          (a, b) =>
            new Date(b.lastMessage?.createdAt ?? b.updatedAt).getTime()
            - new Date(a.lastMessage?.createdAt ?? a.updatedAt).getTime()
        );

        if (active && currentSequence === sequence) onUpdate(listItems);
      } catch (error) {
        console.error("Error transforming conversation list:", error);
        if (active && currentSequence === sequence) {
          onError?.(toError(error));
        }
      }
    },
    (error) => {
      if (active) onError?.(error);
    },
  );
  return () => {
    active = false;
    sequence += 1;
    unsubscribe();
  };
}

/**
 * Reads the counterpart from the conversation document instead of trusting
 * route parameters, which are caller-controlled and may be stale or forged.
 */
export function subscribeToConversationPeer(
  conversationId: string,
  currentUserId: string,
  onUpdate: (peer: ConversationPeer | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return conversationService.subscribeToConversation(
    conversationId,
    (conversation) => {
      if (!conversation) {
        onUpdate(null);
        return;
      }
      if (!conversation.participants.includes(currentUserId)) {
        onError?.(new Error("You are not a participant in this conversation"));
        return;
      }
      const peerId = conversation.participants.find((id) => id !== currentUserId);
      const details = peerId ? conversation.participantDetails?.[peerId] : undefined;
      onUpdate(peerId ? {
        userId: peerId,
        name: details?.name?.trim() || "Unavailable participant",
        avatar: details?.avatar || undefined,
      } : null);
    },
    onError,
  );
}

/**
 * Subscribes to real-time messages in a conversation and transforms them to UI format
 */
export function subscribeToMessages(
  conversationId: string,
  onUpdate: (page: MessagePageViewModel) => void,
  messageLimit: number = 50,
  onError?: (error: Error) => void
): () => void {
  let active = true;
  let sequence = 0;
  const unsubscribe = conversationService.subscribeToMessages(
    conversationId,
    (page) => {
      const currentSequence = ++sequence;
      try {
        const uiMessages = page.messages.map(transformMessageToUI);
        if (active && currentSequence === sequence) onUpdate({
          messages: uiMessages,
          cursor: page.oldestDocument,
          hasMore: page.hasMore,
        });
      } catch (error) {
        if (active && currentSequence === sequence) onError?.(toError(error));
      }
    },
    messageLimit,
    (error) => {
      if (active) onError?.(error);
    },
  );
  return () => {
    active = false;
    sequence += 1;
    unsubscribe();
  };
}

// ========== TRANSFORMATION FUNCTIONS ==========

/**
 * Transforms a database Message to UI MessageViewModel
 */
function transformMessageToUI(
  message: Message
): MessageViewModel {
  return {
    _id: message._id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    senderName: "",
    text: message.text,
    createdAt: timestampToISO(message.createdAt),
    createdAtTimestamp: timestampToMillis(message.createdAt),
  };
}

/**
 * Transforms a database Conversation to UI ConversationViewModel
 */
async function transformConversationToUI(
  conversation: Conversation,
  currentUserId: string
): Promise<ConversationViewModel> {
  // Transform participants
  const participants = Object.entries(conversation.participantDetails).map(
    ([userId, details]) => ({
      userId,
      name: details.name,
      avatar: details.avatar,
    })
  );

  // Fetch and transform last message if exists
  let lastMessage;
  if (conversation.lastMessage) {
    const lastMsgDoc = await getDoc(conversation.lastMessage);
    if (lastMsgDoc.exists()) {
      const msgData = lastMsgDoc.data() as Message;
      const senderDoc = await getDoc(doc(db, COLLECTIONS.PUBLIC_PROFILES, msgData.senderId));
      const senderData = senderDoc.exists()
        ? (senderDoc.data() as PublicProfile)
        : null;

      lastMessage = {
        messageId: lastMsgDoc.id,
        text: msgData.text,
        senderId: msgData.senderId,
        senderName: senderData
          ? `${senderData.firstName} ${senderData.lastName}`
          : "Unknown",
        createdAt: timestampToISO(msgData.createdAt),
      };
    }
  }

  // Transform lastRead timestamps
  const lastRead: { [userId: string]: string } = {};
  for (const [userId, timestamp] of Object.entries(conversation.lastRead)) {
    lastRead[userId] = timestampToISO(timestamp);
  }

  // Calculate unread count
  const unreadCount = await calculateUnreadCount(
    conversation,
    currentUserId,
  );

  return {
    _id: conversation._id,
    participants,
    lastMessage,
    unreadCount,
    lastRead,
    typing: conversation.typing || {},
    createdAt: timestampToISO(conversation.createdAt),
    updatedAt: timestampToISO(conversation.updatedAt),
  };
}

/**
 * Transforms a Conversation to a simplified list item
 */
async function transformToListItem(
  conversation: Conversation,
  currentUserId: string
): Promise<ConversationListItem | null> {
  // Find the other user
  const otherUserId = Object.keys(conversation.participantDetails).find(
    (id) => id !== currentUserId
  );

  const otherUser = otherUserId
    ? {
        userId: otherUserId,
        name: conversation.participantDetails[otherUserId].name,
        avatar: conversation.participantDetails[otherUserId].avatar,
      }
    : {
        userId: "unknown",
        name: "Unknown User",
      };

  // Use the atomic message summary for current records. A bounded history
  // lookup preserves older conversations whose summary is absent or stale.
  let latestMessage: Message | undefined;
  if (conversation.lastMessage) {
    const lastMsgDoc = await getDoc(conversation.lastMessage);
    if (lastMsgDoc.exists()) {
      latestMessage = lastMsgDoc.data() as Message;
    }
  }
  if (!latestMessage) {
    const page = await conversationService.getMessagePage(conversation._id, 1);
    latestMessage = page.messages.at(-1);
  }
  if (!latestMessage) return null;

  const lastMessage = {
    text: typeof latestMessage.text === 'string' ? latestMessage.text : '',
    createdAt: timestampToISO(latestMessage.createdAt),
    isFromMe: latestMessage.senderId === currentUserId,
  };

  // Check if other user is typing
  const isTyping = otherUserId
    ? conversation.typing?.[otherUserId] || false
    : false;

  // Calculate unread count
  const unreadCount = await calculateUnreadCount(
    conversation,
    currentUserId,
  );

  return {
    _id: conversation._id,
    otherUser,
    lastMessage,
    unreadCount,
    isTyping,
    updatedAt: timestampToISO(conversation.updatedAt),
  };
}

// ========== UTILITY FUNCTIONS ==========

function timestampToISO(timestamp: Timestamp | null | undefined): string {
  if (!timestamp || typeof timestamp.toDate !== 'function') {
    return new Date().toISOString();
  }
  return timestamp.toDate().toISOString();
}

function timestampToMillis(timestamp: Timestamp | null | undefined): number {
  if (!timestamp || typeof timestamp.toMillis !== 'function') {
    return Date.now();
  }
  return timestamp.toMillis();
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error("Unable to load messaging data");
}

async function calculateUnreadCount(
  conversation: Conversation,
  userId: string,
): Promise<number> {
  const userLastRead = conversation.lastRead[userId];

  // Build a query for messages in this conversation after the user's lastRead
  const messagesColRef = collection(
    db,
    COLLECTIONS.CONVERSATIONS,
    conversation._id,
    COLLECTIONS.MESSAGES
  );

  const q = userLastRead && typeof userLastRead.toDate === 'function'
    ? query(messagesColRef, where("createdAt", ">", userLastRead))
    : messagesColRef;

  const snapshot = await getDocs(q);

  return snapshot.docs.reduce((count, docSnapshot) => {
    const message = docSnapshot.data() as Message;
    return message.senderId !== userId ? count + 1 : count;
  }, 0);
}
