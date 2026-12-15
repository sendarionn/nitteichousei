import styles from "./AdPlaceholder.module.css";

export function AdPlaceholder() {
  return (
    <aside className={styles.frame} aria-label="広告">
      <div className={styles.screen}>
        <span className={styles.label}>広告</span>
        {/* 掲載開始時はこのブロックを広告コンテンツに差し替える。 */}
        <div className={styles.content}>ここに広告が表示されます</div>
      </div>
    </aside>
  );
}
