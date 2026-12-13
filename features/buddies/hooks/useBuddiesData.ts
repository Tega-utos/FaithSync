'use client'

import useSWR, { mutate as globalMutate } from 'swr'
import { getMyBuddies, BuddyConnectionItem } from '@/features/buddies/services/buddyService'
import { createClient } from '@/lib/supabase/client'

export const BUDDIES_CACHE_KEY = 'sync_buddies_data'

interface BuddiesDataResult {
  active: BuddyConnectionItem[]
  pendingIncoming: BuddyConnectionItem[]
  pendingOutgoing: BuddyConnectionItem[]
  userId: string | null
}

const EMPTY_BUDDIES: BuddyConnectionItem[] = []

export function useBuddiesData() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<BuddiesDataResult | null>(
    BUDDIES_CACHE_KEY,
    async () => {
      const supabase = createClient()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) return null

      const res = await getMyBuddies(user.id, false)
      return {
        ...res,
        userId: user.id,
      }
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      dedupingInterval: 15_000,
      keepPreviousData: true,
    }
  )

  return {
    buddiesData: data || null,
    activeBuddies: data?.active ?? EMPTY_BUDDIES,
    incomingRequests: data?.pendingIncoming ?? EMPTY_BUDDIES,
    outgoingRequests: data?.pendingOutgoing ?? EMPTY_BUDDIES,
    userId: data?.userId || null,
    error,
    isLoading: isLoading && !data, // Only true loading on cold first fetch
    isValidating,
    mutate,
  }
}

export function invalidateBuddiesData() {
  globalMutate(BUDDIES_CACHE_KEY)
}
