import { describe, expect, it, vi } from "vitest";
import { EVERYONE, publish, subscribe } from "../bus";

describe("bus", () => {
  it("signals only the pages of the teachers whose world changed", () => {
    const mona = vi.fn();
    const sara = vi.fn();
    const stopMona = subscribe(["mona"], mona);
    const stopSara = subscribe(["sara"], sara);

    publish(["mona", "mona"]);
    expect(mona).toHaveBeenCalledTimes(1);
    expect(sara).not.toHaveBeenCalled();

    stopMona();
    stopSara();
  });

  it("signals everyone for a platform-wide change, and nobody after unsubscribing", () => {
    const page = vi.fn();
    const stop = subscribe(["mona"], page);
    publish([EVERYONE]);
    expect(page).toHaveBeenCalledTimes(1);

    stop();
    publish(["mona", EVERYONE]);
    expect(page).toHaveBeenCalledTimes(1);
  });
});
