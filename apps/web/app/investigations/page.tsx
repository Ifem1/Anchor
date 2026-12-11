import type { Metadata } from "next";
import { WorkspacePage } from "../workspace";

export const metadata: Metadata = { title: "Investigations | Anchor" };

export default function InvestigationsPage() {
  return <WorkspacePage path="/investigations" />;
}
