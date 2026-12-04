import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { DaysView } from "./days-view";

export default function DailyCallsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <DaysView />
    </Suspense>
  );
}
