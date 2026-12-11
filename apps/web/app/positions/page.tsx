import type { Metadata } from "next";
import { WorkspacePage } from "../workspace";

export const metadata: Metadata = { title: "Positions | Anchor" };

export default function PositionsPage() {
  return <WorkspacePage path="/positions" />;
}
