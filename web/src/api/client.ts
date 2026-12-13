/**
 * `schema.d.ts` は、`mise run openapi-types` が API の OpenAPI から生成する。
 */
import createClient from "openapi-fetch";

import type { components, paths } from "./schema";

export type Schemas = components["schemas"];

// API はデバイスへの操作を 1 つずつ処理するので、前の操作を待つ時間も含めて待つ。発見 (/api/discover) は最長 15 秒待つ。
const TIMEOUT_MS = 30_000;

export const api = createClient<paths>({
  baseUrl: "/",
  // 呼び出し側の中止と時間切れの両方で打ち切る。AbortSignal.any は Safari 17.4 より前に無いので、手で合成する。
  // openapi-fetch は fetch の解決後に本文を読むので、タイマーは解除しない (読み終えた後の中止は何もしない)。
  fetch: (request) => {
    const controller = new AbortController();
    request.signal.addEventListener("abort", () => controller.abort(request.signal.reason), {
      once: true,
    });
    setTimeout(
      () => controller.abort(new DOMException("API request timed out", "TimeoutError")),
      TIMEOUT_MS,
    );
    return fetch(new Request(request, { signal: controller.signal }));
  },
});

const HTTP_UNPROCESSABLE_CONTENT = 422;
const HTTP_BAD_GATEWAY = 502;
const HTTP_GATEWAY_TIMEOUT = 504;

/**
 * 画面に出せる文言の、API の呼び出しの失敗。`status` は API が応答したときの HTTP status で、時間切れ・通信の失敗・
 * API 以外からの応答では無い。
 * 応答が無いときは、接続できなかったのか、送った後に途切れたのか (API が実行したのか) を区別できない。
 */
export class ApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, { status, cause }: { status?: number; cause?: unknown } = {}) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
  }

  /** API とデバイスの間で失敗した。デバイスが操作を受け付けたかどうかは分からない。 */
  get fromDevice(): boolean {
    return this.status === HTTP_BAD_GATEWAY || this.status === HTTP_GATEWAY_TIMEOUT;
  }
}

interface ValidationIssue {
  loc: (string | number)[];
  msg: string;
}

function isValidationIssue(value: unknown): value is ValidationIssue {
  return typeof value === "object" && value !== null && "loc" in value && "msg" in value;
}

/** API の失敗は `{"detail": <文字列>}`、入力の検証の失敗 (422) は `{"detail": [{loc, msg, ...}]}` で返る。 */
function detailOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("detail" in error)) {
    return null;
  }
  const { detail } = error;
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail)) {
    return detail
      .filter(isValidationIssue)
      .map(({ loc, msg }) => `${loc.filter((part) => part !== "body").join(".")}: ${msg}`)
      .join(" / ");
  }
  return null;
}

function messageOf(status: number, detail: string): string {
  switch (status) {
    case HTTP_UNPROCESSABLE_CONTENT:
      return `入力の値を確かめてください (${detail})`;
    case HTTP_BAD_GATEWAY:
      // デバイスが操作を拒んだ・想定外の応答を返した・API が要るサービスをデバイスが持たない、のいずれもある。
      return `デバイスとのやり取りでエラーになりました (${detail})`;
    case HTTP_GATEWAY_TIMEOUT:
      return `デバイスが応答しません。電源とネットワークを確かめてください (${detail})`;
    default:
      return detail;
  }
}

/** openapi-fetch の結果から値を取り出す。失敗は画面に出せる文言の `ApiError` にする。 */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result: Awaited<typeof call>;
  try {
    result = await call;
  } catch (cause) {
    const timedOut = cause instanceof DOMException && cause.name === "TimeoutError";
    throw new ApiError(
      timedOut
        ? "API サーバーが時間内に応答しませんでした"
        : "API サーバーと通信できませんでした。サーバーが起動しているか確かめてください",
      { cause },
    );
  }
  const { data, error, response } = result;
  if (!response.ok || data === undefined) {
    const detail = detailOf(error);
    if (detail === null) {
      // API の失敗は detail を持つ。持たない応答 (API との間の proxy が返す 502 など) は API の応答ではないので、
      // status からデバイスの失敗と判断せず、応答が無いときと同じく扱う。
      throw new ApiError(`API サーバーから想定外の応答が返りました (HTTP ${response.status})`);
    }
    throw new ApiError(messageOf(response.status, detail), { status: response.status });
  }
  return data;
}
