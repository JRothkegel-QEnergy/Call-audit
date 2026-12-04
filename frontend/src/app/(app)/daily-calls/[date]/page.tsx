import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { DayView } from "./day-view";

export default function DayPage({ params }: PageProps<"/daily-calls/[date]">) {
  return <Suspense fallback={<LoadingState />}>{params.then(({ date }) => <DayView date={date} />)}</Suspense>;
}
