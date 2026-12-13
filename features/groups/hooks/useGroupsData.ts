'use client'

import useSWR, { mutate as globalMutate } from 'swr'
import { fetchGroups, GroupItem } from '@/features/groups/services/groupService'

export const GROUPS_CACHE_KEY = 'sync_groups_data'

const EMPTY_GROUPS: GroupItem[] = []

export function useGroupsData() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<GroupItem[]>(
    GROUPS_CACHE_KEY,
    () => fetchGroups(false),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      dedupingInterval: 15_000,
      keepPreviousData: true,
    }
  )

  return {
    groups: data ?? EMPTY_GROUPS,
    error,
    isLoading: isLoading && !data,
    isValidating,
    mutate,
  }
}

export function invalidateGroupsData() {
  globalMutate(GROUPS_CACHE_KEY)
}
