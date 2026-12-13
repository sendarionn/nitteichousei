import { handle, json } from "@/lib/http.ts";
import { type Granularity, jstDay } from "@/lib/metrics.ts";
import { earliestDay, getDashboard, isDay } from "@/lib/metrics-store.ts";
import { isOpsSession, opsConfigured } from "@/lib/ops-auth.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { InputError } from "@/lib/validate.ts";

const GRANS = new Set(["day", "week", "month"]);
const MAX_RANGE_DAYS = 3 * 366;

// 運営者用の集計。有効なログインセッションがなければ 401（未設定なら 404）
// period: 7 / 30 / 90 / all / custom（custom は from・to を YYYY-MM-DD で指定。日本時間）
export function GET(req: Request) {
  return handle(async () => {
    if (!opsConfigured()) return json({ error: "見つかりません" }, 404);
    limitRequest(req, "opsApi");
    if (!(await isOpsSession())) return json({ error: "ログインしてください" }, 401);
    const q = new URL(req.url).searchParams;
    const gran = (q.get("g") ?? "day") as Granularity;
    if (!GRANS.has(gran)) throw new InputError("集計単位が不正です");
    const period = q.get("period") ?? "30";
    const today = jstDay();
    const shift = (n: number) => jstDay(Date.now() - n * 86400_000);
    let from: string;
    let to = today;
    if (period === "7" || period === "30" || period === "90") from = shift(Number(period) - 1);
    else if (period === "all") from = (await earliestDay()) ?? today;
    else if (period === "custom") {
      const f = q.get("from");
      const t = q.get("to");
      if (!isDay(f) || !isDay(t) || f > t) throw new InputError("期間が不正です");
      from = f;
      to = t;
    } else throw new InputError("期間が不正です");
    if ((Date.parse(to) - Date.parse(from)) / 86400_000 > MAX_RANGE_DAYS) throw new InputError("期間は3年以内にしてください");
    return json(await getDashboard(from, to, gran));
  });
}
