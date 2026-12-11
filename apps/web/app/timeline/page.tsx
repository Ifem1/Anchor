import type { Metadata } from "next";
import { WorkspacePage } from "../workspace";

export const metadata: Metadata = { title: "Timeline | Anchor" };

export default function TimelinePage() {
  return <WorkspacePage path="/timeline" />;
}
