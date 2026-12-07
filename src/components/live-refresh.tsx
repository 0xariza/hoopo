"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Keeps a logged-in page current: when the server says this user's data changed (someone gave
 * homework, a learner handed in an answer…), the page reloads its data in place, layout counts
 * included. Typed input and open dialogs stay. After a dropped connection (a phone waking up),
 * it reloads once, since changes may have been missed meanwhile.
 */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One reload for a burst of changes.
    const reload = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    let connected = false;
    const source = new EventSource("/api/live");
    source.addEventListener("change", reload);
    source.addEventListener("open", () => {
      if (connected) reload();
      connected = true;
    });
    return () => {
      clearTimeout(timer);
      source.close();
    };
  }, [router]);
  return null;
}
