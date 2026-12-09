import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { fetchSettings, updateSettings } from "@/lib/api";
import type { Settings, SettingsUpdate } from "@/lib/types";

const queues = new WeakMap<QueryClient, { tail: Promise<unknown>; latest: number; confirmed?: Settings }>();

/** Fetch current application settings. */
export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: fetchSettings });
}

/** Serialize settings writes and publish the last successful response when the queue settles. */
export function useSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["settings"],
    retry: false,
    mutationFn: (data: SettingsUpdate) => {
      let queue = queues.get(qc);
      if (!queue) {
        queue = { tail: Promise.resolve(), latest: 0 };
        queues.set(qc, queue);
      }
      const current = queue;
      const id = ++current.latest;
      void qc.cancelQueries({ queryKey: ["settings"] });
      const request = current.tail.then(async () => {
        try {
          const settings = await updateSettings(data);
          current.confirmed = settings;
          return settings;
        } finally {
          if (id === current.latest && current.confirmed) {
            await qc.cancelQueries({ queryKey: ["settings"] });
          }
          if (id === current.latest) {
            if (current.confirmed) qc.setQueryData(["settings"], current.confirmed);
            queues.delete(qc);
          }
        }
      });
      current.tail = request.catch(() => undefined);
      return request.then(async (settings) => {
        // Keep successful drafts visible until the confirmed settings reach the cache.
        let tail: Promise<unknown>;
        do {
          tail = current.tail;
          await tail;
        } while (tail !== current.tail);
        return settings;
      });
    },
  });
}
