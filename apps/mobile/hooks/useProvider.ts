import { useState, useEffect, useCallback, useRef } from "react";
import {
  getProviderViewModel,
  getAllProvidersWithDetails,
  getProvidersByCategory,
  createOrUpdateProviderProfile,
  searchProviders as repoSearchProviders,
  SearchProvidersParams,
} from "@/repositories/providerRepository";
import { ProviderViewModel, ProviderRegistration } from "@/types/provider";
import { Coordinates } from "@/backend/main/src/utils/geo";
import { useAuth } from "@/contexts/auth";

/**
 * Hook Layer - State Management Wrapper for React Components
 * Uses repository methods and manages loading/error states
 * Provides convenience methods for UI interactions
 *
 * Automatically excludes the current user's own provider profile from all
 * list results so a provider never sees themselves in browse/search.
 */

export interface UseProviderResult {
  provider: ProviderViewModel | null;
  providers: ProviderViewModel[];
  isLoading: boolean;
  error: Error | null;
  fetchAllProviders: (userLocation?: Coordinates | null) => Promise<void>;
  fetchProvidersByCategory: (category: string, userLocation?: Coordinates | null) => Promise<void>;
  searchProviders: (params: SearchProvidersParams) => Promise<void>;
  refetch: (userLocation?: Coordinates | null) => Promise<void>;
  saveProviderProfile: (
    userId: string,
    providerId: string | null,
    registrationData: ProviderRegistration
  ) => Promise<string>;
}

/**
 * Custom hook for managing provider data in React components
 * @param providerId - Optional provider ID to fetch a single provider
 */
export const useProvider = (providerId?: string): UseProviderResult => {
  const [detail, setDetail] = useState<{
    identity: string;
    provider: ProviderViewModel | null;
    loading: boolean;
    error: Error | null;
  }>();
  const detailRequest = useRef(0);
  const invalidateDetail = useCallback(() => { detailRequest.current++; }, []);
  const [providers, setProviders] = useState<ProviderViewModel[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // Get the current user's ID to exclude their own provider profile from lists
  const { user } = useAuth();
  const currentUserId = user?.uid;
  const detailIdentity = JSON.stringify([providerId, currentUserId]);

  // Every request is scoped to its provider and sequence. A late response
  // from a previous route or retry must not open the wrong provider's form.
  const refetch = useCallback(async (userLocation?: Coordinates | null) => {
    if (!providerId) return;
    const request = ++detailRequest.current;
    setDetail({ identity: detailIdentity, provider: null, loading: true, error: null });
    try {
      const provider = await getProviderViewModel(providerId, userLocation);
      if (request === detailRequest.current) {
        setDetail({ identity: detailIdentity, provider, loading: false, error: null });
      }
    } catch (err) {
      if (request === detailRequest.current) {
        setDetail({ identity: detailIdentity, provider: null, loading: false,
          error: err instanceof Error ? err : new Error('Provider load failed') });
      }
    }
  }, [providerId, detailIdentity]);

  useEffect(() => {
    if (providerId) void refetch();
    else setIsLoading(false);
    return invalidateDetail;
  }, [providerId, refetch, invalidateDetail]);

  /**
   * Fetches all providers with details
   * @param userLocation - Optional user location for distance calculation
   */
  const fetchAllProviders = useCallback(async (userLocation?: Coordinates | null) => {
    setIsLoading(true);
    setError(null);

    try {
      const data = await getAllProvidersWithDetails(userLocation, currentUserId);
      setProviders(data);
    } catch (err: any) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [currentUserId]);

  /**
   * Fetches providers by category
   * @param category - The category to filter by
   * @param userLocation - Optional user location for distance calculation
   */
  const fetchProvidersByCategory = useCallback(async (category: string, userLocation?: Coordinates | null) => {
    setIsLoading(true);
    setError(null);

    try {
      const data = await getProvidersByCategory(category, userLocation, currentUserId);
      setProviders(data);
    } catch (err: any) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [currentUserId]);

  /**
   * Searches providers with filters
   * @param params - Search parameters including query, filters, and user location
   */
  const searchProviders = useCallback(async (params: SearchProvidersParams) => {
    setIsLoading(true);
    setError(null);

    try {
      const data = await repoSearchProviders({ ...params, excludeId: currentUserId });
      setProviders(data);
    } catch (err: any) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [currentUserId]);

  /**
   * Creates or updates a provider profile
   * @param userId - The user ID creating/updating the provider profile
   * @param providerId - Optional provider ID for updates (null for new providers)
   * @param registrationData - The provider registration data from the form
   * @returns The provider ID (existing or newly created)
   */
  const saveProviderProfile = useCallback(
    async (
      userId: string,
      targetProviderId: string | null,
      registrationData: ProviderRegistration
    ): Promise<string> => {
      setIsLoading(true);
      setError(null);

      try {
        const resultProviderId = await createOrUpdateProviderProfile(
          userId,
          targetProviderId,
          registrationData
        );

        // If we were tracking this provider, refetch it
        // A successful durable save is not a failure merely because a
        // subsequent read fails. The preview route loads the saved profile.

        return resultProviderId;
      } catch (err: any) {
        setError(err);
        throw err; // Re-throw so the caller can handle the error
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const currentDetail = detail?.identity === detailIdentity ? detail : undefined;
  return {
    provider: currentDetail?.provider ?? null,
    providers,
    isLoading: providerId ? (currentDetail?.loading ?? true) : isLoading,
    error: providerId ? (currentDetail?.error ?? null) : error,
    fetchAllProviders,
    fetchProvidersByCategory,
    searchProviders,
    refetch,
    saveProviderProfile,
  };
};

