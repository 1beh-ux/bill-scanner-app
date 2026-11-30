"use client";

import { Suspense, use } from "react";
import PersonEventPage from "@/components/person/PersonEventPage";

// The one person page (2026-11-30, docs/person-view-engine-2026-11-30.md) in the "health" context.
export default function Page({ params }: { params: Promise<{ id: string; participantId: string }> }) {
  const { id, participantId } = use(params);
  return (
    <Suspense fallback={null}>
      <PersonEventPage eventId={id} participantId={participantId} context="health" />
    </Suspense>
  );
}
