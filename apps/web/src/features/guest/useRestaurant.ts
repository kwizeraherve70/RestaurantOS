import { useQuery } from '@tanstack/react-query';

import { api, queryKeys } from '@/lib/api-client';

export function useRestaurant() {
  return useQuery({
    queryKey: queryKeys.restaurant,
    queryFn: api.restaurant.get,
    staleTime: 5 * 60_000,
  });
}
