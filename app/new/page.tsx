import type { Metadata } from "next";
import { CreateForm } from "@/components/CreateForm.tsx";

export const metadata: Metadata = { title: "イベントを作成 - 日程調整" };

export default function NewEventPage() {
  return (
    <>
      <h1>イベントを作成</h1>
      <CreateForm />
    </>
  );
}
