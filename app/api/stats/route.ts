import { handle, json } from "@/lib/http.ts";
import { type Granularity, jstDay } from "@/lib/metrics.ts";
import { getPublicStats, isDay, oldestPublicDay, publicEarliestDay } from "@/lib/metrics-store.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { InputError } from "@/lib/validate.ts";

const GRANS = new Set(["day", "week", "month"]);
const MIN_CUSTOM_DAYS = 7;

// 公開統計（認証なし）。集計済みのデータをメモリから返し、リクエストごとにDBで集計しない
// period: 7 / 30 / 90 / all / custom（custom は from・to を YYYY-MM-DD で指定。日本時間。7日以上、統計の保存期間内）
export function GET(req: Request) {
  return handle(async () => {
    limitRequest(req, "stats");
    const q = new URL(req.url).searchParams;
    const gran = (q.get("g") ?? "day") as Granularity;
    if (!GRANS.has(gran)) throw new InputError("集計単位が不正です");
    const period = q.get("period") ?? "30";
    const today = jstDay();
    const oldest = oldestPublicDay();
    const shift = (n: number) => jstDay(Date.now() - n * 86400_000);
    let from: string;
    let to = today;
    if (period === "7" || period === "30" || period === "90") from = shift(Number(period) - 1);
    else if (period === "all") from = (await publicEarliestDay()) ?? today;
    else if (period === "custom") {
      const f = q.get("from");
      const t = q.get("to");
      if (!isDay(f) || !isDay(t) || f > t) throw new InputError("期間が不正です");
      if (f < oldest || t > today) throw new InputError(`期間は ${oldest} から今日までの範囲で指定してください`);
      if ((Date.parse(t) - Date.parse(f)) / 86400_000 + 1 < MIN_CUSTOM_DAYS) throw new InputError(`期間は${MIN_CUSTOM_DAYS}日以上にしてください`);
      from = f;
      to = t;
    } else throw new InputError("期間が不正です");
    if (from < oldest) from = oldest;
    return json(await getPublicStats(from, to, gran));
  });
}
