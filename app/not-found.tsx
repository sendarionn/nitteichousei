import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>ページが見つかりません</h1>
      <p>
        URLを確認してください。<Link href="/new">イベントを作成</Link>
      </p>
    </>
  );
}
