// API はデバイスへの操作を 1 つずつ処理するので、前の操作を待つ時間も含めて待つ。発見 (/api/discover) は最長 15 秒待つ。
const TIMEOUT_MS = 30_000;

const HTTP_UNPROCESSABLE_CONTENT = 422;
const HTTP_BAD_GATEWAY = 502;
const HTTP_GATEWAY_TIMEOUT = 504;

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

/**
 * orval が生成する API の関数 (`generated.ts`) が要求を送る fetch。成功の応答の本文を返し、失敗は画面に出せる文言の
 * `ApiError` にする。呼び出し側の中止と時間切れの両方で打ち切る。AbortSignal.any は Safari 17.4 より前に無いので、
 * 手で合成する。時間切れかは、fetch が投げる例外の種類ではなくタイマーが打ち切ったかで決める (本文を読む途中の中止を
 * AbortError で返すブラウザがある)。
 */
export async function fetcher<T>(url: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  const { signal } = init;
  if (signal?.aborted === true) {
    controller.abort(signal.reason);
  }
  // 照会は同じ signal を画面を離れるまで使い回すので、終わった要求の listener は外す。
  const listening = new AbortController();
  signal?.addEventListener("abort", () => controller.abort(signal.reason), {
    once: true,
    signal: listening.signal,
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    // 呼び出し側が先に中止していたら、その中止として扱う。
    timedOut = !controller.signal.aborted;
    controller.abort();
  }, TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
    text = await response.text();
  } catch (cause) {
    throw new ApiError(
      timedOut
        ? "API サーバーが時間内に応答しませんでした"
        : "API サーバーと通信できませんでした。サーバーが起動しているか確かめてください",
      { cause },
    );
  } finally {
    clearTimeout(timer);
    listening.abort();
  }
  let body: unknown;
  let parseError: SyntaxError | undefined;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) {
      throw cause;
    }
    parseError = cause;
  }
  if (!response.ok || body === undefined) {
    const detail = response.ok ? null : detailOf(body);
    if (detail === null) {
      // API の失敗は detail を持つ。持たない応答 (API との間の proxy が返す 502 など) は API の応答ではないので、
      // status からデバイスの失敗と判断せず、応答が無いときと同じく扱う。
      throw new ApiError(`API サーバーから想定外の応答が返りました (HTTP ${response.status})`, {
        cause: parseError,
      });
    }
    throw new ApiError(messageOf(response.status, detail), { status: response.status });
  }
  // 本文の形は API の OpenAPI から生成した呼び出し側の型 (T) に従う。
  return body as T;
}
