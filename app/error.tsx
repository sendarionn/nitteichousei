"use client";

// サーバー側の失敗（DBの休止からの復帰中・接続不能など）で表示する。詳細はユーザーに出さない
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <h1>一時的に表示できません</h1>
      <p>しばらく待ってから再読み込みしてください</p>
      <button type="button" className="secondary" onClick={reset}>
        再読み込み
      </button>
    </>
  );
}
