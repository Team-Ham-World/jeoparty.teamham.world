import type { Metadata } from "next";
import { PackEditorRoute } from "@/features/editor/packs-route";

export const metadata: Metadata = { title: "Edit pack" };

export default function EditPackPage() {
  return <PackEditorRoute />;
}
