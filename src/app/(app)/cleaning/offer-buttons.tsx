"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { acceptOffer, declineOffer } from "./actions";

export default function OfferButtons({ offerId }: { offerId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function respond(accept: boolean) {
    setBusy(true);
    setError(null);
    const result = accept ? await acceptOffer(offerId) : await declineOffer(offerId);
    setBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => respond(true)}
          className="flex-1 rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          가능
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => respond(false)}
          className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-600 disabled:opacity-50"
        >
          어려움
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
