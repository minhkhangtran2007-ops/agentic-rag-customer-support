"use client";

// Giao diện điều hành chính của ứng dụng CSKH:
// phân tích phản hồi, hiển thị kết quả và quản trị SOP.

import { useTheme } from "next-themes";
import {
  useEffect,
  useEffectEvent,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronDown,
  ClipboardList,
  Clock3,
  Copy,
  Database,
  Download,
  Edit3,
  FileText,
  Hexagon,
  LoaderCircle,
  Menu,
  MessageSquareText,
  Monitor,
  Moon,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  Zap,
} from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const API_KEY = process.env.NEXT_PUBLIC_API_KEY || "";
const ANALYZE_URL = `${API_BASE_URL}/api/v1/analyze`;
const ANALYZE_STREAM_URL = `${ANALYZE_URL}/stream`;
const ANALYTICS_URL = `${API_BASE_URL}/api/v1/analytics`;
const FEEDBACK_URL = `${API_BASE_URL}/api/v1/feedback`;
const SOPS_URL = `${API_BASE_URL}/api/v1/sops`;

const normalizeDraftText = (text: string) =>
  text.replace(/\\n/g, "\n").replace(/\n{3,}/g, "\n\n");

const splitDraftParagraphs = (text: string) =>
  text
    .replace(/\\n/g, "\n")
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

const apiHeaders = (includeJsonContentType = false): HeadersInit => ({
  "X-API-Key": API_KEY,
  ...(includeJsonContentType ? { "Content-Type": "application/json" } : {}),
});

type ThemeMode = "light" | "dark" | "system";
type FeedbackRating = "like" | "dislike";
type InputMode = "single" | "batch";
type BatchRowStatus = "pending" | "processing" | "completed" | "error";
type SampleCategory =
  | "shipping"
  | "product_quality"
  | "service_attitude"
  | "crisis"
  | "billing_invoice"
  | "policy_inquiry";

type SopItem = {
  policy_id: string;
  content: string;
  category?: string;
  similarity_score?: number;
};

type SopRecord = {
  id: number | string;
  sop_code?: string;
  category: string;
  title: string;
  content: string;
};

type AgentStep = {
  step: string;
  status: string;
  detail: string;
};

type AnalyzeResult = {
  log_id: string;
  raw_review: string;
  category: string;
  issue_summary: string;
  urgency_level: string;
  retrieved_sop: SopItem[];
  proposed_solution: string[];
  response_draft: string;
  agent_steps: AgentStep[];
  safety_warning: string | null;
  is_cached: boolean;
  execution_time_ms: number;
};

type StreamingClassification = {
  category: string;
  issue_summary: string;
  urgency_level: string;
  safety_warning: string | null;
};

type StreamingRetrieval = {
  retrieved_sop: SopItem[];
  agent_steps: AgentStep[];
};

type RecentAnalysisLog = {
  id: number | string;
  log_id: string;
  created_at: string;
  customer_query: string;
  intent: string;
  execution_time_ms: number;
};

type AnalyticsSummary = {
  total_cases: number;
  avg_latency_ms: number;
  like_count: number;
  dislike_count: number;
  recent_logs: RecentAnalysisLog[];
};

type BatchRow = {
  id: number;
  raw_review: string;
  status: BatchRowStatus;
  result: AnalyzeResult | null;
  error: string;
};

const EMPTY_ANALYTICS: AnalyticsSummary = {
  total_cases: 0,
  avg_latency_ms: 0,
  like_count: 0,
  dislike_count: 0,
  recent_logs: [],
};

const samples: {
  label: string;
  category: SampleCategory;
  emoji: string;
  text: string;
}[] = [
  {
    label: "Giao hàng trễ & hoàn tiền",
    category: "shipping",
    emoji: "🚚",
    text: "Đơn hàng của tôi đã trễ 4 ngày so với dự kiến. Nếu không thể giao trong hôm nay, vui lòng hướng dẫn tôi làm thủ tục hoàn tiền.",
  },
  {
    label: "Lỗi thanh toán trùng lặp",
    category: "billing_invoice",
    emoji: "💳",
    text: "Tôi bị trừ tiền hai lần cho cùng một đơn hàng. Vui lòng kiểm tra giao dịch và hoàn lại khoản thanh toán bị trùng.",
  },
  {
    label: "Yêu cầu xuất hóa đơn VAT",
    category: "policy_inquiry",
    emoji: "🧾",
    text: "Tôi cần xuất hóa đơn VAT cho đơn hàng vừa mua. Vui lòng hướng dẫn cách cung cấp thông tin công ty và nhận hóa đơn.",
  },
  {
    label: "Sản phẩm lỗi & đổi trả",
    category: "product_quality",
    emoji: "📦",
    text: "Sản phẩm tôi vừa nhận bị bung chỉ ở tay áo và màu thực tế khác so với hình. Tôi muốn được hỗ trợ đổi sản phẩm.",
  },
];

const categoryLabels: Record<string, string> = {
  positive_feedback: "Phản hồi tích cực",
  policy_inquiry: "Hỏi chính sách",
  order_delivery: "Đơn hàng & Giao vận",
  product_defect: "Lỗi sản phẩm",
  billing_invoice: "Thanh toán & Hóa đơn",
  shipping: "Vận chuyển & Giao nhận",
  product_quality: "Chất lượng sản phẩm",
  return_refund: "Đổi trả & Hoàn tiền",
  service_attitude: "Thái độ phục vụ",
  general_inquiry: "Tư vấn & Khác",
  crisis: "Khủng hoảng",
};

const categoryStyles: Record<string, string> = {
  positive_feedback:
    "border-emerald-400/20 bg-emerald-400/10 text-emerald-700 dark:text-emerald-300",
  policy_inquiry:
    "border-purple-400/20 bg-purple-400/10 text-purple-700 dark:text-purple-300",
  order_delivery:
    "border-sky-400/20 bg-sky-400/10 text-sky-700 dark:text-sky-300",
  product_defect:
    "border-violet-400/20 bg-violet-400/10 text-violet-700 dark:text-violet-300",
  shipping:
    "border-sky-400/20 bg-sky-400/10 text-sky-700 dark:text-sky-300",
  product_quality:
    "border-violet-400/20 bg-violet-400/10 text-violet-700 dark:text-violet-300",
  return_refund:
    "border-amber-400/20 bg-amber-400/10 text-amber-700 dark:text-amber-300",
  billing_invoice:
    "border-cyan-400/20 bg-cyan-400/10 text-cyan-700 dark:text-cyan-300",
  service_attitude:
    "border-indigo-400/20 bg-indigo-400/10 text-indigo-700 dark:text-indigo-300",
  general_inquiry:
    "border-purple-400/20 bg-purple-400/10 text-purple-700 dark:text-purple-300",
  crisis:
    "border-rose-400/20 bg-rose-400/10 text-rose-700 dark:text-rose-300",
};

const agentStepLabels: Record<string, string> = {
  intent_classification: "Phân loại ý định",
  order_lookup: "Tra cứu đơn hàng",
  hybrid_search: "Tìm kiếm SOP",
  draft_generation: "Sinh bản nháp",
  self_reflection: "Tự kiểm duyệt",
  refinement: "Chỉnh sửa bản nháp",
  guardrail: "Kiểm tra an toàn",
};

const agentStatusLabels: Record<string, string> = {
  completed: "Hoàn tất",
  fallback: "Dự phòng",
  skipped: "Không cần",
  passed: "Đạt",
  revised: "Cần chỉnh sửa",
  blocked: "Đã chặn",
};

const urgencyLabels: Record<string, string> = {
  low: "Thấp",
  medium: "Trung bình",
  high: "Cao",
  critical: "Nghiêm trọng",
  thấp: "Thấp",
  "trung bình": "Trung bình",
  cao: "Cao",
  "khẩn cấp": "Khẩn cấp",
};

const urgencyStyles: Record<string, string> = {
  low: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400",
  medium:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400",
  high:
    "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400",
  critical:
    "border-rose-200 bg-rose-50 text-rose-700 shadow-[0_0_20px_rgba(244,63,94,0.12)] dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400",
  thấp:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400",
  "trung bình":
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-400",
  cao: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400",
  "khẩn cấp":
    "border-rose-200 bg-rose-50 text-rose-700 shadow-[0_0_20px_rgba(244,63,94,0.12)] dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400",
};

const panelClass = "dashboard-panel";
const statusBadgeClass =
  "status-badge inline-flex items-center justify-center text-center leading-tight px-3 py-1 rounded-full";
const headingClass = "text-zinc-900 dark:text-zinc-100";
const secondaryClass = "text-zinc-500 dark:text-zinc-400";
const subtleBorderClass = "border-zinc-200 dark:border-white/10";

const subscribeToMount = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSopItem(value: unknown): value is SopItem {
  return (
    isRecord(value) &&
    typeof value.policy_id === "string" &&
    typeof value.content === "string" &&
    (value.category === undefined || typeof value.category === "string") &&
    (value.similarity_score === undefined ||
      typeof value.similarity_score === "number")
  );
}

function isSopRecord(value: unknown): value is SopRecord {
  return (
    isRecord(value) &&
    (typeof value.id === "number" || typeof value.id === "string") &&
    (value.sop_code === undefined || typeof value.sop_code === "string") &&
    typeof value.category === "string" &&
    typeof value.title === "string" &&
    typeof value.content === "string"
  );
}

function isAgentStep(value: unknown): value is AgentStep {
  return (
    isRecord(value) &&
    typeof value.step === "string" &&
    typeof value.status === "string" &&
    typeof value.detail === "string"
  );
}

function isRecentAnalysisLog(value: unknown): value is RecentAnalysisLog {
  return (
    isRecord(value) &&
    (typeof value.id === "number" || typeof value.id === "string") &&
    typeof value.log_id === "string" &&
    typeof value.created_at === "string" &&
    typeof value.customer_query === "string" &&
    typeof value.intent === "string" &&
    typeof value.execution_time_ms === "number"
  );
}

function isAnalyticsSummary(value: unknown): value is AnalyticsSummary {
  return (
    isRecord(value) &&
    typeof value.total_cases === "number" &&
    typeof value.avg_latency_ms === "number" &&
    typeof value.like_count === "number" &&
    typeof value.dislike_count === "number" &&
    Array.isArray(value.recent_logs) &&
    value.recent_logs.every(isRecentAnalysisLog)
  );
}

function isAnalyzeResult(value: unknown): value is AnalyzeResult {
  return (
    isRecord(value) &&
    typeof value.log_id === "string" &&
    typeof value.raw_review === "string" &&
    typeof value.category === "string" &&
    typeof value.issue_summary === "string" &&
    typeof value.urgency_level === "string" &&
    Array.isArray(value.retrieved_sop) &&
    value.retrieved_sop.every(isSopItem) &&
    Array.isArray(value.proposed_solution) &&
    value.proposed_solution.every((step) => typeof step === "string") &&
    typeof value.response_draft === "string" &&
    Array.isArray(value.agent_steps) &&
    value.agent_steps.every(isAgentStep) &&
    (value.safety_warning === null ||
      typeof value.safety_warning === "string") &&
    typeof value.is_cached === "boolean" &&
    typeof value.execution_time_ms === "number"
  );
}

function formatExecutionTime(milliseconds: number) {
  return milliseconds >= 1000
    ? `${(milliseconds / 1000).toFixed(1)} giây`
    : `${Math.round(milliseconds)} ms`;
}

function parseCsvRows(csvText: string): string[] {
  // Bỏ BOM đầu file để tiêu đề CSV không bị nhận nhầm thành tên cột.
  // Trình phân tích giữ trạng thái trong dấu ngoặc kép để không tách sai ô có dấu phẩy hoặc xuống dòng.
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const character = csvText[index];
    const nextCharacter = csvText[index + 1];
    if (character === '"' && inQuotes && nextCharacter === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      inQuotes = !inQuotes;
    } else if (character === "," && !inQuotes) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !inQuotes) {
      if (character === "\r" && nextCharacter === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }

  if (cell || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }

  if (inQuotes) throw new Error("File CSV có dấu ngoặc kép chưa đóng.");
  if (rows.length < 2) {
    throw new Error("File CSV cần có dòng tiêu đề và ít nhất một review.");
  }

  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  const rawReviewIndex = headers.indexOf("raw_review");
  if (rawReviewIndex < 0) {
    throw new Error("File CSV phải có cột `raw_review`.");
  }

  const reviews = rows
    .slice(1)
    .map((values) => values[rawReviewIndex]?.trim() ?? "")
    .filter(Boolean);
  if (reviews.length === 0) {
    throw new Error("File CSV không có review hợp lệ trong cột `raw_review`.");
  }
  return reviews;
}

function escapeCsvValue(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

export default function Home() {
  const { setTheme, theme } = useTheme();
  const mounted = useSyncExternalStore(
    subscribeToMount,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [rawReview, setRawReview] = useState("");
  const [selectedSample, setSelectedSample] =
    useState<SampleCategory | null>(null);
  const [inputMode, setInputMode] = useState<InputMode>("single");
  const [batchFileName, setBatchFileName] = useState("");
  const [batchRows, setBatchRows] = useState<BatchRow[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [editedDraft, setEditedDraft] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [analysisStage, setAnalysisStage] = useState(
    "Đang phân loại ý định...",
  );
  const [streamClassification, setStreamClassification] =
    useState<StreamingClassification | null>(null);
  const [streamRetrieval, setStreamRetrieval] =
    useState<StreamingRetrieval | null>(null);
  const [streamDraft, setStreamDraft] = useState("");
  const [error, setError] = useState("");
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [feedbackSubmitting, setFeedbackSubmitting] =
    useState<FeedbackRating | null>(null);
  const [feedbackToast, setFeedbackToast] = useState<{
    message: string;
    isError: boolean;
  } | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary>(
    EMPTY_ANALYTICS,
  );
  const [analyticsLoaded, setAnalyticsLoaded] = useState(false);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sopOpen, setSopOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sops, setSops] = useState<SopRecord[]>([]);
  const [sopsLoading, setSopsLoading] = useState(false);
  const [sopsError, setSopsError] = useState("");
  const [sopSubmitting, setSopSubmitting] = useState(false);
  const [sopSearch, setSopSearch] = useState("");
  const [editingSopId, setEditingSopId] = useState<number | string | null>(null);
  const [expandedSopIds, setExpandedSopIds] = useState<Set<string>>(new Set());
  const [sopForm, setSopForm] = useState({
    category: "van_chuyen",
    title: "",
    content: "",
  });
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressCompleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localAnalysisUpdates = useRef<RecentAnalysisLog[]>([]);
  const analysisInProgress = useRef(false);
  const requestFinished = useRef(false);
  const resultsRef = useRef<HTMLElement | null>(null);
  const responseDraftRef = useRef<HTMLTextAreaElement | null>(null);

  const loadAnalytics = useCallback(
    async (signal?: AbortSignal, showLoading = true) => {
      if (showLoading) setAnalyticsLoading(true);
      try {
        const response = await fetch(ANALYTICS_URL, {
          cache: "no-store",
          headers: apiHeaders(),
          signal,
        });
        if (!response.ok) {
          throw new Error("Không thể tải thống kê và lịch sử phân tích.");
        }

        const payload: unknown = await response.json();
        if (!isAnalyticsSummary(payload)) {
          throw new Error("Dữ liệu thống kê từ máy chủ không đúng định dạng.");
        }

        const persistedLogIds = new Set(
          payload.recent_logs.map((log) => log.log_id),
        );
        const pendingLocalLogs = localAnalysisUpdates.current.filter(
          (log) => !persistedLogIds.has(log.log_id),
        );
        const mergedTotal = payload.total_cases + pendingLocalLogs.length;
        const mergedAverage =
          mergedTotal > 0
            ? (
                payload.avg_latency_ms * payload.total_cases +
                pendingLocalLogs.reduce(
                  (total, log) => total + log.execution_time_ms,
                  0,
                )
              ) / mergedTotal
            : 0;
        const recentLogs = [
          ...pendingLocalLogs,
          ...payload.recent_logs.filter(
            (log) =>
              !pendingLocalLogs.some(
                (pending) => pending.log_id === log.log_id,
              ),
          ),
        ].slice(0, 10);

        localAnalysisUpdates.current =
          localAnalysisUpdates.current.filter(
            (log) => !persistedLogIds.has(log.log_id),
          );
        setAnalytics({
          ...payload,
          total_cases: mergedTotal,
          avg_latency_ms: mergedAverage,
          recent_logs: recentLogs,
        });
        setAnalyticsLoaded(true);
        setAnalyticsError("");
      } catch (analyticsLoadError) {
        if (signal?.aborted) return;
        setAnalyticsError(
          analyticsLoadError instanceof Error
            ? analyticsLoadError.message
            : "Không thể tải thống kê phân tích.",
        );
      } finally {
        if (!signal?.aborted) setAnalyticsLoading(false);
      }
    },
    [],
  );

  const loadSops = useCallback(async () => {
    setSopsLoading(true);
    setSopsError("");
    try {
      const response = await fetch(SOPS_URL, {
        cache: "no-store",
        headers: apiHeaders(),
      });
      if (!response.ok) {
        throw new Error("Không thể tải danh sách SOP.");
      }
      const payload: unknown = await response.json();
      if (!Array.isArray(payload) || !payload.every(isSopRecord)) {
        throw new Error("Dữ liệu SOP từ máy chủ không đúng định dạng.");
      }
      setSops(payload);
    } catch (sopLoadError) {
      setSopsError(
        sopLoadError instanceof Error
          ? sopLoadError.message
          : "Không thể tải danh sách SOP.",
      );
    } finally {
      setSopsLoading(false);
    }
  }, []);

  const openSopManager = () => {
    setSopOpen(true);
    void loadSops();
  };

  const handleSopSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sopSubmitting) return;
    setSopSubmitting(true);
    setSopsError("");
    try {
      const response = await fetch(
        editingSopId === null
          ? SOPS_URL
          : `${SOPS_URL}/${encodeURIComponent(String(editingSopId))}`,
        {
        method: editingSopId === null ? "POST" : "PUT",
        headers: apiHeaders(true),
        body: JSON.stringify(sopForm),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail =
          isRecord(payload) && typeof payload.detail === "string"
            ? payload.detail
            : editingSopId === null
              ? "Không thể thêm quy định SOP."
              : "Không thể cập nhật quy định SOP.";
        throw new Error(detail);
      }
      if (!isSopRecord(payload)) {
        throw new Error("Dữ liệu SOP không đúng định dạng.");
      }
      setSops((current) =>
        editingSopId === null
          ? [payload, ...current]
          : current.map((sop) => (sop.id === editingSopId ? payload : sop)),
      );
      setSopForm({ category: "van_chuyen", title: "", content: "" });
      setEditingSopId(null);
    } catch (sopSubmitError) {
      setSopsError(
        sopSubmitError instanceof Error
          ? sopSubmitError.message
          : "Không thể lưu quy định SOP.",
      );
    } finally {
      setSopSubmitting(false);
    }
  };

  const startEditingSop = (sop: SopRecord) => {
    setEditingSopId(sop.id);
    setSopForm({
      category: sop.category,
      title: sop.title,
      content: sop.content,
    });
    setSopsError("");
  };

  const cancelEditingSop = () => {
    setEditingSopId(null);
    setSopForm({ category: "van_chuyen", title: "", content: "" });
  };

  const deleteSop = async (sop: SopRecord) => {
    if (!window.confirm(`Xóa SOP “${sop.title}”?`)) return;
    setSopsError("");
    try {
      const response = await fetch(
        `${SOPS_URL}/${encodeURIComponent(String(sop.id))}`,
        {
          method: "DELETE",
          headers: apiHeaders(),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail =
          isRecord(payload) && typeof payload.detail === "string"
            ? payload.detail
            : "Không thể xóa quy định SOP.";
        throw new Error(detail);
      }
      setSops((current) => current.filter((item) => item.id !== sop.id));
      if (editingSopId === sop.id) cancelEditingSop();
    } catch (sopDeleteError) {
      setSopsError(
        sopDeleteError instanceof Error
          ? sopDeleteError.message
          : "Không thể xóa quy định SOP.",
      );
    }
  };

  useEffect(() => {
    let isActive = true;
    let controller: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout>;

    const checkBackend = async () => {
      controller = new AbortController();
      try {
        const response = await fetch(`${API_BASE_URL}/`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (isActive) setBackendOnline(response.ok);
      } catch {
        if (isActive) setBackendOnline(false);
      } finally {
        if (isActive) retryTimer = setTimeout(checkBackend, 30_000);
      }
    };

    void checkBackend();
    return () => {
      isActive = false;
      controller?.abort();
      clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadAnalytics(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [loadAnalytics]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      if (progressCompleteTimer.current) {
        clearTimeout(progressCompleteTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isLoading) return;

    const startedAt = performance.now();
    const interval = setInterval(() => {
      if (requestFinished.current) return;
      const elapsedMs = performance.now() - startedAt;
      const progressTime = Math.min(elapsedMs / 7000, 1);
      const easedProgress = 10 + 80 * (1 - (1 - progressTime) ** 3);
      setProgress((current) =>
        Math.max(current, Math.min(90, easedProgress)),
      );
    }, 100);

    return () => clearInterval(interval);
  }, [isLoading]);

  useEffect(() => {
    if (!result || !window.matchMedia("(max-width: 1023px)").matches) return;

    const frame = window.requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [result]);

  useEffect(() => {
    const textarea = responseDraftRef.current;
    if (!textarea) return;

    const resizeTextarea = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        textarea.style.height = "auto";
        textarea.style.height = `${textarea.scrollHeight}px`;
      } else {
        textarea.style.height = "";
      }
    };

    resizeTextarea();
    window.addEventListener("resize", resizeTextarea);
    return () => window.removeEventListener("resize", resizeTextarea);
  }, [editedDraft, isLoading]);

  const acceptAnalysisResult = (payload: AnalyzeResult) => {
    setResult(payload);
    setEditedDraft(normalizeDraftText(payload.response_draft));
    const localLog: RecentAnalysisLog = {
      id: payload.log_id,
      log_id: payload.log_id,
      created_at: new Date().toISOString(),
      customer_query: payload.raw_review,
      intent: payload.category,
      execution_time_ms: payload.execution_time_ms,
    };
    localAnalysisUpdates.current = [
      localLog,
      ...localAnalysisUpdates.current.filter(
        (log) => log.log_id !== payload.log_id,
      ),
    ];
    setAnalytics((current) => {
      const totalCases = current.total_cases + 1;
      return {
        ...current,
        total_cases: totalCases,
        avg_latency_ms:
          (current.avg_latency_ms * current.total_cases +
            payload.execution_time_ms) /
          totalCases,
        recent_logs: [
          localLog,
          ...current.recent_logs.filter(
            (log) => log.log_id !== payload.log_id,
          ),
        ].slice(0, 10),
      };
    });
    setBackendOnline(true);
  };

  const runAnalysis = async (input: string) => {
    if (analysisInProgress.current) return;
    setResult(null);
    setStreamClassification(null);
    setStreamRetrieval(null);
    setStreamDraft("");
    const review = input.trim();
    if (!review) {
      setError("Vui lòng nhập nội dung phản hồi trước khi phân tích.");
      return;
    }

    analysisInProgress.current = true;
    requestFinished.current = false;
    setProgress(10);
    setAnalysisStage("Đang phân loại ý định...");
    if (progressCompleteTimer.current) {
      clearTimeout(progressCompleteTimer.current);
    }
    setIsLoading(true);
    setError("");
    setCopyError("");
    setCopied(false);
    setFeedbackToast(null);

    try {
      const response = await fetch(ANALYZE_STREAM_URL, {
        method: "POST",
        headers: apiHeaders(true),
        body: JSON.stringify({ raw_review: review }),
      });

      if (!response.ok) {
        let detail = `Backend trả về lỗi HTTP ${response.status}.`;
        try {
          const errorPayload: unknown = await response.json();
          if (
            isRecord(errorPayload) &&
            typeof errorPayload.detail === "string" &&
            errorPayload.detail.trim()
          ) {
            detail = errorPayload.detail;
          }
        } catch {
          // Giữ thông báo HTTP mặc định nếu response không phải JSON hợp lệ.
        }
        throw new Error(detail);
      }

      if (!response.body) {
        throw new Error("Backend không trả về luồng dữ liệu phân tích.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedFinalResult = false;

      const handleStreamData = (rawData: string) => {
        const eventValue: unknown = JSON.parse(rawData);
        if (
          !isRecord(eventValue) ||
          typeof eventValue.type !== "string"
        ) {
          throw new Error("Sự kiện streaming từ máy chủ không hợp lệ.");
        }
        const eventData: unknown = eventValue.data;

        if (eventValue.type === "classification") {
          if (
            !isRecord(eventData) ||
            typeof eventData.category !== "string" ||
            typeof eventData.issue_summary !== "string" ||
            typeof eventData.urgency_level !== "string"
          ) {
            throw new Error("Dữ liệu phân loại streaming không hợp lệ.");
          }
          const safetyWarning =
            typeof eventData.safety_warning === "string"
              ? eventData.safety_warning
              : null;
          setStreamClassification({
            category: eventData.category,
            issue_summary: eventData.issue_summary,
            urgency_level: eventData.urgency_level,
            safety_warning: safetyWarning,
          });
          setAnalysisStage(
            safetyWarning
              ? "Đã phát hiện nội dung cần kiểm tra an toàn..."
              : "Đang tra cứu đơn hàng & SOP...",
          );
          setProgress((current) => Math.max(current, 35));
          return;
        }

        if (eventValue.type === "retrieval") {
          if (
            !isRecord(eventData) ||
            !Array.isArray(eventData.retrieved_sop) ||
            !eventData.retrieved_sop.every(isSopItem) ||
            !Array.isArray(eventData.agent_steps) ||
            !eventData.agent_steps.every(isAgentStep)
          ) {
            throw new Error("Dữ liệu tra cứu streaming không hợp lệ.");
          }
          setStreamRetrieval({
            retrieved_sop: eventData.retrieved_sop,
            agent_steps: eventData.agent_steps,
          });
          setAnalysisStage("Đang soạn câu phản hồi...");
          setProgress((current) => Math.max(current, 65));
          return;
        }

        if (eventValue.type === "draft_chunk") {
          if (!isRecord(eventData) || typeof eventData.text !== "string") {
            throw new Error("Đoạn phản hồi streaming không hợp lệ.");
          }
          const reset = eventData.reset === true;
          setStreamDraft((current) =>
            reset ? eventData.text as string : current + eventData.text,
          );
          return;
        }

        if (
          eventValue.type === "cache_hit" ||
          eventValue.type === "complete"
        ) {
          if (!isAnalyzeResult(eventData)) {
            throw new Error("Dữ liệu kết quả từ máy chủ không đúng định dạng.");
          }
          acceptAnalysisResult(eventData);
          setStreamDraft(normalizeDraftText(eventData.response_draft));
          setAnalysisStage("Đã hoàn tất phân tích.");
          setProgress(100);
          receivedFinalResult = true;
          return;
        }

        if (eventValue.type === "error") {
          const detail =
            isRecord(eventData) && typeof eventData.detail === "string"
              ? eventData.detail
              : "Luồng phân tích thất bại.";
          throw new Error(detail);
        }
      };

      const handleEventBlock = (block: string) => {
        const dataLines = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /, ""));
        if (dataLines.length > 0) {
          handleStreamData(dataLines.join("\n"));
        }
      };

      try {
        while (true) {
          // Ghép từng khối mạng vì một khối SSE có thể chứa nhiều event hoặc bị cắt giữa Unicode/JSON.
          const { value, done } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let boundary = buffer.search(/\r?\n\r?\n/);
          while (boundary >= 0) {
            const delimiter = buffer
              .slice(boundary)
              .match(/^\r?\n\r?\n/)?.[0] ?? "\n\n";
            handleEventBlock(buffer.slice(0, boundary));
            buffer = buffer.slice(boundary + delimiter.length);
            boundary = buffer.search(/\r?\n\r?\n/);
          }
          if (done) {
            if (buffer.trim()) handleEventBlock(buffer);
            break;
          }
        }
        if (!receivedFinalResult) {
          throw new Error("Luồng phân tích kết thúc trước khi có kết quả.");
        }
      } catch (streamError) {
        await reader.cancel(streamError);
        throw streamError;
      } finally {
        reader.releaseLock();
      }
    } catch (requestError) {
      const errorMessage =
        requestError instanceof TypeError
          ? "Backend server (port 8000) chưa được bật"
          : requestError instanceof Error
            ? requestError.message
            : "Lỗi không xác định.";
      setError(`Không thể phân tích: ${errorMessage}`);
      if (requestError instanceof TypeError) setBackendOnline(false);
    } finally {
      analysisInProgress.current = false;
      requestFinished.current = true;
      setProgress(100);
      progressCompleteTimer.current = setTimeout(() => {
        setIsLoading(false);
        setProgress(0);
      }, 180);
    }
  };

  const handleAnalyze = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runAnalysis(rawReview);
  };

  const handleGlobalAnalyzeShortcut = useEffectEvent(
    (event: WindowEventMap["keydown"]) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key !== "Enter" ||
        inputMode !== "single" ||
        historyOpen ||
        sopOpen
      ) {
        return;
      }

      const activeElement = document.activeElement;
      const reviewTextarea = document.getElementById("raw-review");
      if (activeElement === reviewTextarea) return;
      if (
        (activeElement instanceof HTMLTextAreaElement ||
          activeElement instanceof HTMLInputElement) &&
        activeElement !== reviewTextarea
      ) {
        return;
      }
      if (!rawReview.trim() || isLoading) return;

      event.preventDefault();
      void runAnalysis(rawReview);
    },
  );

  useEffect(() => {
    if (inputMode !== "single") return;
    window.addEventListener("keydown", handleGlobalAnalyzeShortcut, true);
    return () =>
      window.removeEventListener("keydown", handleGlobalAnalyzeShortcut, true);
  }, [inputMode]);

  const handleBatchFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Vui lòng chọn file có định dạng .csv.");
      return;
    }

    try {
      const reviews = parseCsvRows(await file.text());
      setBatchFileName(file.name);
      setBatchRows(
        reviews.map((review, index) => ({
          id: index,
          raw_review: review,
          status: "pending",
          result: null,
          error: "",
        })),
      );
      setBatchProgress(0);
      setError("");
    } catch (fileError) {
      setBatchFileName("");
      setBatchRows([]);
      setBatchProgress(0);
      setError(
        fileError instanceof Error
          ? fileError.message
          : "Không thể đọc file CSV.",
      );
    }
  };

  const analyzeBatchRow = async (review: string): Promise<AnalyzeResult> => {
    const response = await fetch(ANALYZE_URL, {
      method: "POST",
      headers: apiHeaders(true),
      body: JSON.stringify({ raw_review: review }),
    });
    if (!response.ok) {
      throw new Error(`Backend trả về lỗi HTTP ${response.status}.`);
    }
    const payload: unknown = await response.json();
    if (!isAnalyzeResult(payload)) {
      throw new Error("Dữ liệu kết quả từ máy chủ không đúng định dạng.");
    }
    return payload;
  };

  const runBatchAnalysis = async () => {
    if (batchRunning || batchRows.length === 0) return;
    setBatchRunning(true);
    setBatchProgress(0);
    setError("");

    for (let index = 0; index < batchRows.length; index += 1) {
      const row = batchRows[index];
      setBatchRows((current) =>
        current.map((item) =>
          item.id === row.id
            ? { ...item, status: "processing", error: "" }
            : item,
        ),
      );
      try {
        const analysis = await analyzeBatchRow(row.raw_review);
        setBatchRows((current) =>
          current.map((item) =>
            item.id === row.id
              ? { ...item, status: "completed", result: analysis }
              : item,
          ),
        );
      } catch (batchError) {
        setBatchRows((current) =>
          current.map((item) =>
            item.id === row.id
              ? {
                  ...item,
                  status: "error",
                  error:
                    batchError instanceof Error
                      ? batchError.message
                      : "Không thể phân tích review này.",
                }
              : item,
          ),
        );
      } finally {
        setBatchProgress(Math.round(((index + 1) / batchRows.length) * 100));
      }
    }
    setBatchRunning(false);
  };

  const downloadBatchTemplate = () => {
    const blob = new Blob(["raw_review\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "mau-phan-tich-hang-loat.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportBatchResults = () => {
    const rows = [
      ["raw_review", "category", "urgency_level", "response_draft", "status"],
      ...batchRows.map((row) => [
        row.raw_review,
        row.result?.category ?? "",
        row.result?.urgency_level ?? "",
        normalizeDraftText(row.result?.response_draft ?? row.error),
        row.status,
      ]),
    ];
    const csv = rows.map((row) => row.map(escapeCsvValue).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ket-qua-phan-tich-hang-loat.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleTextareaKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key === "Enter" &&
      !historyOpen &&
      !sopOpen &&
      !isLoading &&
      rawReview.trim()
    ) {
      event.preventDefault();
      void runAnalysis(rawReview);
    }
  };

  const handleCopy = async () => {
    if (!result || !editedDraft.trim()) {
      setCopyError("Dự thảo phản hồi không được để trống.");
      return;
    }
    try {
      await navigator.clipboard.writeText(editedDraft);
      setCopyError("");
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError("Không thể sao chép. Vui lòng kiểm tra quyền trình duyệt.");
    }
  };

  const handleFeedback = async (rating: FeedbackRating) => {
    if (!result || !editedDraft.trim() || feedbackSubmitting) return;
    setFeedbackSubmitting(rating);
    setFeedbackToast(null);

    try {
      const response = await fetch(FEEDBACK_URL, {
        method: "POST",
        headers: apiHeaders(true),
        body: JSON.stringify({
          log_id: result.log_id,
          rating,
          edited_response: editedDraft,
        }),
      });

      if (!response.ok) {
        let message = "Không thể lưu phản hồi đánh giá. Vui lòng thử lại.";
        try {
          const errorPayload: unknown = await response.json();
          if (
            isRecord(errorPayload) &&
            typeof errorPayload.detail === "string" &&
            errorPayload.detail.trim()
          ) {
            message = errorPayload.detail;
          }
        } catch {
          // Giữ thông báo phản hồi mặc định nếu dữ liệu trả về không phải JSON hợp lệ.
        }
        throw new Error(message);
      }

      setFeedbackToast({
        message: "Cảm ơn bạn đã phản hồi!",
        isError: false,
      });
      setAnalytics((current) => ({
        ...current,
        like_count: current.like_count + (rating === "like" ? 1 : 0),
        dislike_count: current.dislike_count + (rating === "dislike" ? 1 : 0),
      }));
    } catch (feedbackError) {
      setFeedbackToast({
        message:
          feedbackError instanceof Error
            ? feedbackError.message
            : "Đã xảy ra lỗi khi gửi đánh giá.",
        isError: true,
      });
    } finally {
      setFeedbackSubmitting(null);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      feedbackTimer.current = setTimeout(() => setFeedbackToast(null), 3000);
    }
  };

  const selectSample = (category: SampleCategory, text: string) => {
    setInputMode("single");
    setRawReview(text);
    setSelectedSample(category);
    setError("");
  };

  const currentTheme = mounted ? (theme ?? "dark") : "dark";
  const viewResult: AnalyzeResult = result ?? {
    log_id: "",
    raw_review: rawReview,
    category: streamClassification?.category ?? "",
    issue_summary: streamClassification?.issue_summary ?? "",
    urgency_level: streamClassification?.urgency_level ?? "",
    retrieved_sop: streamRetrieval?.retrieved_sop ?? [],
    proposed_solution: [],
    response_draft: streamDraft,
    agent_steps: streamRetrieval?.agent_steps ?? [],
    safety_warning: streamClassification?.safety_warning ?? null,
    is_cached: false,
    execution_time_ms: 0,
  };
  const viewUrgency =
    viewResult.urgency_level.trim().toLocaleLowerCase("vi-VN");
  const viewCategory = viewResult.category.toLowerCase();

  return (
    <main className="dashboard-shell relative min-h-screen overflow-x-clip bg-[#f1f5f9] text-zinc-900 transition-colors dark:bg-[#07090d] dark:text-zinc-100">
      <div
        aria-hidden="true"
        className="dashboard-ambient pointer-events-none absolute inset-0 z-0 overflow-hidden"
      />
      <div aria-hidden="true" className="blueprint-frame absolute inset-0 z-0 pointer-events-none overflow-hidden">
        <span className="blueprint-rail rail-left" />
        <span className="blueprint-rail rail-right" />
        <span className="blueprint-hatch hatch-top-right" />
        <span className="blueprint-hatch hatch-bottom-left" />
      </div>

      <div className="dashboard-header-wrap sticky top-4 z-40 mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
      <header className="dashboard-header relative flex h-14 w-full items-center justify-between gap-3 rounded-lg border border-zinc-200/80 bg-white/95 px-4 dark:border-white/10 dark:bg-[#0e1116]/95">
        <div className="dashboard-header-inner flex h-full w-full items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="brand-mark relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md dark:bg-sky-400 dark:text-zinc-950">
              <Hexagon aria-hidden="true" size={23} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                  Trợ Lý CSKH <span className="text-blue-600 dark:text-sky-400">AI</span>
                </h1>
                <span className="dashboard-chip hidden rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 sm:inline-flex">
                  v1.0 · Groq &amp; Supabase
                </span>
              </div>
              <p className="mt-0.5 hidden text-[11px] text-zinc-500 dark:text-zinc-400 sm:block">
                Phân tích phản hồi · Đối chiếu SOP · Đề xuất hỗ trợ
              </p>
            </div>
            <button
              type="button"
              aria-label={mobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="mobile-menu-toggle ml-auto inline-flex size-10 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 dark:border-white/10 dark:text-zinc-200"
            >
              {mobileMenuOpen ? <X aria-hidden="true" size={18} /> : <Menu aria-hidden="true" size={18} />}
            </button>
          </div>

          <div className={`header-controls dashboard-controls flex items-center justify-end gap-2 ${mobileMenuOpen ? "is-open" : ""}`}>
            <div className="header-actions flex flex-nowrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen(true);
                  setMobileMenuOpen(false);
                  void loadAnalytics();
                }}
                aria-label="Mở lịch sử phân tích"
                className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-zinc-200 bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
              >
                <Clock3 aria-hidden="true" size={14} />
                Lịch sử phân tích
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openSopManager();
                }}
                aria-label="Mở quản lý SOP"
                className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-emerald-300/50 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-emerald-400/20 dark:text-emerald-200"
              >
                <FileText aria-hidden="true" size={14} />
                Quản lý SOP
              </button>
            </div>

            <div
              aria-label="Chọn giao diện"
              className="theme-switcher relative grid min-w-[276px] shrink-0 grid-cols-3 items-center rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 dark:border-white/10 dark:bg-white/[0.04]"
              data-active={currentTheme}
              role="group"
            >
              <span className="theme-switcher-indicator" aria-hidden="true" />
              {(
                [
                  { value: "light", label: "Sáng", icon: Sun },
                  { value: "dark", label: "Tối", icon: Moon },
                  { value: "system", label: "Hệ thống", icon: Monitor },
                ] as const
              ).map(({ value, label, icon: Icon }) => {
                const isSelected = currentTheme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-label={`Giao diện ${label.toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => setTheme(value satisfies ThemeMode)}
                    className={`theme-switcher-option relative z-10 flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60 ${
                      isSelected
                        ? "text-zinc-900 dark:text-white"
                        : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                    }`}
                  >
                    <Icon aria-hidden="true" size={14} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 pb-8 pt-0 sm:px-6 lg:px-8">
        <div className="hero-workbench-flow flex w-full flex-col">
        <section className="aurora-hero hero-content relative flex flex-col items-center gap-3.5 px-2 pt-6 text-center sm:px-6 sm:pt-8">
          <div className="hero-badge mx-auto inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold">
            <Sparkles aria-hidden="true" size={15} />
            Hệ thống điều phối đa luồng Agentic RAG
          </div>
          <h2 className="relative mx-auto max-w-4xl text-balance text-[32px] font-medium leading-[1.12] tracking-tight text-slate-900 dark:text-white sm:text-4xl lg:text-[54px]">
            Điều phối &amp; Phản hồi CSKH
            <span className="aurora-gradient-text mt-1 block">Chuẩn xác tức thì.</span>
          </h2>
          <p className="mx-auto max-w-[540px] text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Nhập yêu cầu hoặc tải tệp khiếu nại của khách hàng — hệ thống tự động đối chiếu quy chuẩn SOP nội bộ và soạn thảo câu phản hồi chính xác.
          </p>
          <div className="hero-perks flex flex-wrap justify-center gap-2">
            {[
              "Đối chiếu SOP tự động",
              "Phân tích đa tác nhân",
              "Phản hồi chuẩn xác tức thì",
            ].map((feature) => (
              <span key={feature} className="hero-perk inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium">
                <Check aria-hidden="true" size={13} />
                {feature}
              </span>
            ))}
          </div>
          <div className="telemetry-strip mx-auto inline-flex flex-wrap items-center justify-center gap-3 rounded-full border px-4 py-2 text-[11px] font-medium">
            <span className="inline-flex items-center gap-2">
              <span
                className={`size-2 rounded-full ${
                  backendOnline === true
                    ? "bg-emerald-500"
                    : backendOnline === false
                      ? "bg-rose-500"
                      : "bg-slate-400"
                }`}
              />
              {backendOnline === true
                ? "Hệ thống sẵn sàng"
                : backendOnline === false
                  ? "Máy chủ chưa kết nối"
                  : "Đang kiểm tra hệ thống"}
            </span>
            <span className="telemetry-divider" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5">
              <ClipboardList aria-hidden="true" size={13} />
              {analyticsLoaded
                ? `${analytics.total_cases.toLocaleString("vi-VN")} case đã xử lý`
                : "Đang tải số liệu"}
            </span>
            <span className="telemetry-divider" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5">
              <Zap aria-hidden="true" size={13} />
              TB{" "}
              {analyticsLoaded
                ? formatExecutionTime(analytics.avg_latency_ms)
                : "—"}
            </span>
          </div>
          <div aria-hidden="true" className="blueprint-divider relative mt-1.5 mb-5 w-full -mx-2 sm:-mx-6">
            <span className="blueprint-divider-anchor blueprint-divider-anchor-left" />
            <span className="blueprint-divider-anchor blueprint-divider-anchor-right" />
          </div>
        </section>

        <div className="workbench-grid grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className={`${panelClass} glass-panel workbench-input relative overflow-hidden lg:col-span-7`}>
            <span aria-hidden="true" className="corner-bracket corner-top-left" />
            <span aria-hidden="true" className="corner-bracket corner-top-right" />
            <span aria-hidden="true" className="corner-bracket corner-bottom-left" />
            <span aria-hidden="true" className="corner-bracket corner-bottom-right" />
            <div className={`flex items-start gap-3.5 border-b ${subtleBorderClass} px-5 py-5 sm:px-6`}>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                <MessageSquareText aria-hidden="true" size={19} />
              </div>
              <div>
                <h2 className={`text-sm font-semibold ${headingClass}`}>
                  Nội dung phản hồi từ khách hàng
                </h2>
                <p className={`mt-1 text-xs leading-5 ${secondaryClass}`}>
                  Dán ý kiến của khách để phân loại sự cố và tìm hướng xử lý
                  phù hợp.
                </p>
              </div>
            </div>

            <div className="workbench-tabs px-5 pt-4 sm:px-6">
              <div
                aria-label="Chế độ nhập liệu"
                className="segmented-control relative inline-grid w-auto min-w-[230px] grid-cols-2 items-center rounded-lg border p-0.5"
                data-active={inputMode}
                role="group"
              >
                <span className="segmented-indicator" aria-hidden="true" />
                {[
                  { value: "single" as const, label: "Nhập đơn lẻ", icon: MessageSquareText },
                  { value: "batch" as const, label: "Tải lên CSV", icon: FileText },
                ].map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    disabled={isLoading || batchRunning}
                    onClick={() => setInputMode(value)}
                    aria-pressed={inputMode === value}
                    className={`relative z-10 flex min-h-8 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
                      inputMode === value
                        ? "text-blue-700 dark:text-sky-300"
                        : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                    }`}
                  >
                    <Icon aria-hidden="true" size={14} />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {inputMode === "single" ? (
            <form onSubmit={handleAnalyze} className="space-y-5 p-5 sm:p-6">
              <div>
                <label
                  htmlFor="raw-review"
                  className="mb-2.5 flex items-center justify-between text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Nội dung phản hồi
                  <span className="font-normal text-zinc-400">
                    {rawReview.length}/5000
                  </span>
                </label>
                <textarea
                  id="raw-review"
                  spellCheck={false}
                  value={rawReview}
                  onChange={(event) => {
                    setRawReview(event.target.value);
                    setSelectedSample(null);
                    if (error) setError("");
                  }}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder="Nhập hoặc dán ý kiến, đánh giá, khiếu nại của khách hàng vào đây..."
                  rows={5}
                  maxLength={5000}
                  className="w-full resize-y rounded-2xl border border-zinc-200 bg-slate-50/80 px-4 py-3.5 text-sm leading-6 text-zinc-800 outline-none transition duration-150 ease-out placeholder:text-zinc-400 focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-white/10 dark:bg-black/20 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-950/70 dark:focus:ring-indigo-500/40"
                />
                <p className="mt-2 text-right text-[10px] text-zinc-400 dark:text-zinc-500">
                  Phím tắt: Ctrl + Enter
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isLoading || !rawReview.trim()}
                  className="primary-action group relative flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl px-5 py-3 text-sm font-bold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-55 sm:w-auto"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-150 ease-out group-hover:translate-x-full"
                  />
                  <span className="relative inline-flex items-center gap-2">
                    {isLoading ? (
                      <>
                        <LoaderCircle
                          aria-hidden="true"
                          className="animate-spin"
                          size={17}
                        />
                        Đang phân tích...
                      </>
                    ) : (
                      <>
                        <Sparkles aria-hidden="true" size={17} />
                        Phân tích phản hồi
                        <ArrowUpRight
                          aria-hidden="true"
                          className="transition-transform duration-150 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                          size={16}
                        />
                      </>
                    )}
                  </span>
                </button>
              </div>
              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-zinc-400 dark:text-zinc-500">
                <ShieldCheck aria-hidden="true" size={13} />
                Phân tích an toàn, đối chiếu quy trình hỗ trợ
              </p>
            </form>
            ) : (
              <div className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className={`text-sm font-semibold ${headingClass}`}>
                      Phân tích hàng loạt từ CSV
                    </h3>
                    <p className={`mt-1 text-xs leading-5 ${secondaryClass}`}>
                      File cần có cột <code className="rounded bg-zinc-100 px-1 dark:bg-white/10">raw_review</code>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={downloadBatchTemplate}
                    className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/15 dark:text-indigo-200"
                  >
                    <Download aria-hidden="true" size={14} />
                    Tải file mẫu
                  </button>
                </div>

                <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-300/70 bg-indigo-50/40 px-4 py-5 text-center transition hover:border-indigo-500 hover:bg-indigo-50 dark:border-indigo-400/25 dark:bg-indigo-500/5 dark:hover:bg-indigo-500/10">
                  <FileText aria-hidden="true" className="text-indigo-500" size={24} />
                  <span className={`mt-2 text-sm font-semibold ${headingClass}`}>
                    {batchFileName || "Chọn file CSV để bắt đầu"}
                  </span>
                  <span className={`mt-1 text-xs ${secondaryClass}`}>
                    Chỉ hỗ trợ định dạng .csv
                  </span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => void handleBatchFile(event)}
                    disabled={batchRunning}
                    className="sr-only"
                  />
                </label>

                {batchRows.length > 0 && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className={`text-xs ${secondaryClass}`}>
                        Đã tải {batchRows.length} review
                      </p>
                      <button
                        type="button"
                        onClick={() => void runBatchAnalysis()}
                        disabled={batchRunning}
                        className="primary-action inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {batchRunning ? (
                          <LoaderCircle aria-hidden="true" className="animate-spin" size={15} />
                        ) : (
                          <Send aria-hidden="true" size={15} />
                        )}
                        {batchRunning ? "Đang phân tích..." : "Phân tích hàng loạt"}
                      </button>
                    </div>

                    {batchRunning && (
                      <div>
                        <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400 transition-[width]"
                            style={{ width: `${batchProgress}%` }}
                          />
                        </div>
                        <p className={`mt-1 text-right text-[11px] ${secondaryClass}`}>
                          {batchProgress}%
                        </p>
                      </div>
                    )}

                    <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-white/10">
                      <table className="w-full min-w-[700px] text-left text-xs">
                        <thead className="bg-zinc-50 dark:bg-white/[0.04]">
                          <tr>
                            <th className="px-3 py-3 font-semibold">Review</th>
                            <th className="px-3 py-3 font-semibold">Danh mục</th>
                            <th className="px-3 py-3 font-semibold">Mức độ</th>
                            <th className="px-3 py-3 font-semibold">Dự thảo phản hồi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200 dark:divide-white/10">
                          {batchRows.map((row) => (
                            <tr key={row.id} className="align-top">
                              <td className="max-w-[240px] px-3 py-3 leading-5">{row.raw_review}</td>
                              <td className="px-3 py-3">
                                {row.result ? (
                                  <span className={`${statusBadgeClass} border font-semibold ${categoryStyles[row.result.category.toLowerCase()] ?? "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                                    {categoryLabels[row.result.category.toLowerCase()] ?? row.result.category}
                                  </span>
                                ) : row.status === "error" ? (
                                  <span className="text-rose-600 dark:text-rose-300">{row.error}</span>
                                ) : (
                                  <span className={`inline-flex items-center gap-1.5 ${secondaryClass}`}>
                                    {row.status === "processing" && <LoaderCircle aria-hidden="true" className="animate-spin" size={13} />}
                                    {row.status === "processing" ? "Đang xử lý" : "Chờ xử lý"}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                {row.result ? (
                                  <span className={`${statusBadgeClass} whitespace-nowrap border font-semibold ${urgencyStyles[row.result.urgency_level.toLowerCase()] ?? "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                                    {urgencyLabels[row.result.urgency_level.toLowerCase()] ?? row.result.urgency_level}
                                  </span>
                                ) : "—"}
                              </td>
                              <td className={`max-w-[280px] px-3 py-3 leading-5 ${secondaryClass}`}>
                                <div className="space-y-2.5">
                                  {splitDraftParagraphs(
                                    row.result?.response_draft ??
                                      (row.status === "error" ? row.error : "—"),
                                  ).map((paragraph, paragraphIndex) => (
                                    <p
                                      key={`${paragraphIndex}-${paragraph}`}
                                      className={paragraph.startsWith("- ") ? "pl-3" : undefined}
                                    >
                                      {paragraph.startsWith("- ")
                                        ? `• ${paragraph.slice(2)}`
                                        : paragraph}
                                    </p>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {!batchRunning && batchRows.some((row) => row.status === "completed" || row.status === "error") && (
                      <button
                        type="button"
                        onClick={exportBatchResults}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-200"
                      >
                        <Download aria-hidden="true" size={15} />
                        Xuất kết quả CSV
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          <aside className="workbench-sidebar space-y-5 lg:col-span-5">
            <section className={`${panelClass} glass-panel quick-presets p-5 sm:p-6`}>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="section-kicker">01 / QUICK TEST PRESETS</p>
                  <h2 className={`mt-1 text-sm font-semibold ${headingClass}`}>
                    Kịch bản mẫu kiểm thử nhanh
                  </h2>
                </div>
                <span className="count-badge">{samples.length}</span>
              </div>
              <div className="space-y-2">
                {samples.map(({ label, category: sampleCategory, emoji, text }) => (
                  <button
                    key={sampleCategory}
                    type="button"
                    disabled={isLoading || batchRunning}
                    aria-pressed={selectedSample === sampleCategory}
                    onClick={() => selectSample(sampleCategory, text)}
                    className={`quick-preset flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                      selectedSample === sampleCategory
                        ? "quick-preset-selected"
                        : ""
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <span className="preset-icon" aria-hidden="true">{emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-xs font-semibold ${headingClass}`}>{label}</span>
                      <span className={`mt-1 block line-clamp-2 text-[11px] leading-5 ${secondaryClass}`}>
                        {text}
                      </span>
                    </span>
                    <ArrowUpRight aria-hidden="true" className="preset-arrow mt-0.5 shrink-0" size={14} />
                  </button>
                ))}
              </div>
            </section>

          </aside>
        </div>
        <section className={`${panelClass} glass-panel pipeline-panel mt-5 p-5 sm:p-6`}>
          <div className="mb-5">
            <p className="section-kicker">02 / AGENTIC RAG FLOW</p>
            <h2 className={`mt-1 text-sm font-semibold ${headingClass}`}>
              Kiến trúc xử lý
            </h2>
          </div>
          <ol className="pipeline-list grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                icon: BadgeCheck,
                title: "Phân loại & Trích xuất ý định",
                detail: "Nhận diện chủ đề, mức độ và tín hiệu chính.",
              },
              {
                icon: Database,
                title: "Truy xuất đối chiếu SOP",
                detail: "Tìm quy trình liên quan trong tri thức nội bộ.",
              },
              {
                icon: ShieldCheck,
                title: "Tổng hợp & Kiểm duyệt phản hồi",
                detail: "Soạn câu trả lời rõ ràng, đúng chính sách.",
              },
            ].map(({ icon: Icon, title, detail }, index) => (
              <li className="pipeline-step" key={title}>
                <span className="pipeline-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="pipeline-icon">
                  <Icon aria-hidden="true" size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-xs font-semibold ${headingClass}`}>{title}</span>
                  <span className={`mt-1 block text-[11px] leading-5 ${secondaryClass}`}>{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
        </div>

        <section
          ref={resultsRef}
          aria-live="polite"
          className="result-section min-w-0 scroll-mt-24"
        >
          {isLoading || result ? (
            <div className="result-bento glass-panel relative p-4 sm:p-5">
              <span aria-hidden="true" className="corner-bracket corner-top-left" />
              <span aria-hidden="true" className="corner-bracket corner-top-right" />
              <span aria-hidden="true" className="corner-bracket corner-bottom-left" />
              <span aria-hidden="true" className="corner-bracket corner-bottom-right" />
              <div className="result-heading flex flex-col gap-1 px-4 pt-1 sm:flex-row sm:items-end sm:justify-between sm:px-5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
                    {isLoading ? "Đang phân tích phản hồi" : "Kết quả phân tích"}
                  </p>
                  <h2 className={`mt-1 font-serif text-2xl font-normal tracking-wide ${headingClass}`}>
                    Tổng quan xử lý
                  </h2>
                </div>
                <p className={`text-xs ${secondaryClass}`}>
                  {isLoading ? analysisStage : "Kết quả dựa trên nội dung phản hồi khách hàng"}
                </p>
              </div>

              {viewResult.safety_warning && (
                <p
                  className="result-warning rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-sm leading-6 text-amber-800 dark:text-amber-200"
                  role="alert"
                >
                  {viewResult.safety_warning}
                </p>
              )}

              <div className="result-workbench-grid grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="result-left-column lg:col-span-7 flex flex-col gap-4 min-w-0">
              <div className="result-overview grid h-auto min-h-0 w-full gap-3 self-start sm:grid-cols-3">
                <article className={`${panelClass} relative overflow-hidden p-4`}>
                  <div
                    aria-hidden="true"
                    className="absolute -right-7 -top-8 size-24 rounded-full bg-indigo-500/10 blur-2xl"
                  />
                  <div className="relative flex items-center justify-between">
                    <span className={`text-xs font-medium ${secondaryClass}`}>
                      Tốc độ phản hồi
                    </span>
                    <Clock3
                      aria-hidden="true"
                      className="text-indigo-500 dark:text-indigo-300"
                      size={16}
                    />
                  </div>
                  {isLoading ? (
                    <div className="dashboard-skeleton relative mt-4 h-8 w-28 rounded-lg" aria-label="Đang tải tốc độ phản hồi" />
                  ) : (
                    <>
                      <p className={`relative mt-3 text-2xl font-semibold tracking-tight ${headingClass}`}>
                        {formatExecutionTime(viewResult.execution_time_ms)}
                      </p>
                      <span
                        className={`${statusBadgeClass} relative mt-2 gap-1.5 border text-[10px] font-semibold ${
                          viewResult.is_cached
                            ? "animate-pulse border-cyan-400/20 bg-cyan-400/10 text-cyan-700 shadow-[0_0_16px_rgba(34,211,238,0.10)] dark:text-cyan-300"
                            : "border-emerald-400/20 bg-emerald-400/10 text-emerald-700 dark:text-emerald-300"
                        }`}
                      >
                        {viewResult.is_cached ? (
                          <Zap aria-hidden="true" size={11} />
                        ) : (
                          <Sparkles aria-hidden="true" size={11} />
                        )}
                        {viewResult.is_cached
                          ? "Trích xuất từ Cache"
                          : "Phân tích trực tiếp bởi LLM"}
                      </span>
                    </>
                  )}
                </article>

                <article className={`${panelClass} p-4`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-medium ${secondaryClass}`}>
                      Danh mục sự cố
                    </span>
                    <BadgeCheck
                      aria-hidden="true"
                      className="text-indigo-500 dark:text-indigo-300"
                      size={16}
                    />
                  </div>
                  {viewResult.category ? (
                    <>
                      <span
                        className={`${statusBadgeClass} mt-4 border text-xs font-semibold ${
                          categoryStyles[viewCategory] ??
                          "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {categoryLabels[viewCategory] ?? viewResult.category}
                      </span>
                      <p className={`mt-2 truncate text-[11px] ${secondaryClass}`}>
                        Nhóm: {viewResult.category}
                      </p>
                    </>
                  ) : (
                    <div className="dashboard-skeleton mt-4 h-7 w-36 rounded-full" aria-label="Đang tải danh mục sự cố" />
                  )}
                </article>

                <article className={`${panelClass} p-4`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-medium ${secondaryClass}`}>
                      Mức độ khẩn cấp
                    </span>
                    <AlertCircle
                      aria-hidden="true"
                      className={`${
                        viewUrgency === "critical" || viewUrgency === "khẩn cấp"
                          || viewUrgency === "high" || viewUrgency === "cao"
                          ? "text-rose-500"
                          : viewUrgency === "medium" || viewUrgency === "trung bình"
                            ? "text-amber-500"
                            : viewUrgency === "low" || viewUrgency === "thấp"
                              ? "text-emerald-500"
                              : "text-zinc-400"
                      }`}
                      size={16}
                    />
                  </div>
                  {viewResult.urgency_level ? (
                    <>
                      <span
                        className={`${statusBadgeClass} mt-4 whitespace-nowrap border text-xs font-semibold ${
                          urgencyStyles[viewUrgency] ??
                          "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {urgencyLabels[viewUrgency] ?? viewResult.urgency_level}
                      </span>
                      <p className={`mt-2 text-[11px] ${secondaryClass}`}>
                        Ưu tiên: {viewResult.urgency_level}
                      </p>
                    </>
                  ) : (
                    <div className="dashboard-skeleton mt-4 h-7 w-24 rounded-full" aria-label="Đang tải mức độ khẩn cấp" />
                  )}
                </article>
              </div>

              <article className={`result-draft ${panelClass} relative flex flex-col overflow-visible`}>
                <span aria-hidden="true" className="corner-bracket corner-top-left" />
                <span aria-hidden="true" className="corner-bracket corner-top-right" />
                <span aria-hidden="true" className="corner-bracket corner-bottom-left" />
                <span aria-hidden="true" className="corner-bracket corner-bottom-right" />
                <div className="flex min-w-0 flex-col gap-3 border-b border-zinc-200/80 bg-zinc-100/60 px-5 py-4 dark:border-white/10 dark:bg-white/[0.025] sm:px-6 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex shrink-0 w-9 h-9 aspect-square items-center justify-center rounded-xl border border-indigo-400/15 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                      <MessageSquareText aria-hidden="true" size={17} />
                    </div>
                    <div>
                      <h3 className={`whitespace-nowrap text-sm font-semibold ${headingClass}`}>
                        Dự thảo câu phản hồi
                      </h3>
                      <p className={`mt-0.5 text-[11px] ${secondaryClass}`}>
                        Có thể chỉnh sửa trước khi gửi cho khách hàng
                      </p>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleFeedback("like")}
                      disabled={
                        feedbackSubmitting !== null || !editedDraft.trim()
                      }
                      aria-label="Đánh giá bản nháp phù hợp"
                      className="inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-all duration-150 ease-out hover:-translate-y-px hover:border-emerald-400/50 hover:bg-emerald-500/15 hover:shadow-md active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-200"
                    >
                      {feedbackSubmitting === "like" ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="animate-spin"
                          size={14}
                        />
                      ) : (
                        <ThumbsUp aria-hidden="true" size={14} />
                      )}
                      Phù hợp
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFeedback("dislike")}
                      disabled={
                        feedbackSubmitting !== null || !editedDraft.trim()
                      }
                      aria-label="Đánh giá bản nháp chưa phù hợp"
                      className="inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-all duration-150 ease-out hover:-translate-y-px hover:border-rose-400/50 hover:bg-rose-500/15 hover:shadow-md active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-rose-200"
                    >
                      {feedbackSubmitting === "dislike" ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="animate-spin"
                          size={14}
                        />
                      ) : (
                        <ThumbsDown aria-hidden="true" size={14} />
                      )}
                      Chưa phù hợp
                    </button>
                    <button
                      type="button"
                      onClick={handleCopy}
                      disabled={isLoading || !editedDraft.trim()}
                      className={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all duration-150 ease-out hover:-translate-y-px hover:shadow-md active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
                        copied
                          ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-indigo-400/25 bg-indigo-500/10 text-indigo-700 hover:border-indigo-400/50 hover:bg-indigo-500/15 dark:text-indigo-200"
                      }`}
                    >
                      {copied ? (
                        <Check
                          aria-hidden="true"
                          className="text-emerald-500"
                          size={14}
                        />
                      ) : (
                        <Copy aria-hidden="true" size={14} />
                      )}
                      {copied ? "Đã sao chép!" : "Sao chép phản hồi"}
                    </button>
                  </div>
                </div>
                <blockquote className="relative flex min-h-[210px] flex-col overflow-visible px-5 py-5 sm:px-6">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-5 top-3 z-0 select-none pl-1 font-serif text-4xl leading-none text-blue-600/20 dark:text-sky-400/25 sm:left-6"
                  >
                    “
                  </span>
                  {isLoading ? (
                    streamDraft ? (
                      <div
                        aria-live="polite"
                        className={`relative min-h-[210px] flex-1 space-y-2.5 rounded-2xl border border-zinc-200/80 bg-slate-50/80 py-4 pl-10 pr-4 text-sm leading-7 ${secondaryClass} dark:border-white/[0.06] dark:bg-black/20`}
                      >
                        {splitDraftParagraphs(streamDraft).map(
                          (paragraph, paragraphIndex) => (
                            <p
                              key={`${paragraphIndex}-${paragraph}`}
                              className={
                                paragraph.startsWith("- ") ? "pl-3" : undefined
                              }
                            >
                              {paragraph.startsWith("- ")
                                ? `• ${paragraph.slice(2)}`
                                : paragraph}
                            </p>
                          ),
                        )}
                        <span
                          aria-hidden="true"
                          className="ml-0.5 inline-block animate-pulse text-indigo-500"
                        >
                          ▍
                        </span>
                      </div>
                    ) : (
                      <div className="relative space-y-2 rounded-2xl border border-zinc-200/80 bg-slate-50/80 px-4 py-5 pl-10 dark:border-white/[0.06] dark:bg-black/20" aria-label="Đang tải dự thảo câu phản hồi">
                        <div className="dashboard-skeleton h-4 w-full rounded" />
                        <div className="dashboard-skeleton h-4 w-11/12 rounded" />
                        <div className="dashboard-skeleton h-4 w-2/3 rounded" />
                      </div>
                    )
                  ) : (
                    <>
                      <label className="sr-only" htmlFor="response-draft">
                        Chỉnh sửa dự thảo câu phản hồi
                      </label>
                      <textarea
                        id="response-draft"
                        ref={responseDraftRef}
                        spellCheck={false}
                        value={editedDraft}
                        onChange={(event) => setEditedDraft(event.target.value)}
                        rows={5}
                        className="relative min-h-[240px] max-h-[420px] w-full overflow-y-auto resize-none whitespace-pre-line rounded-2xl border border-zinc-200/80 bg-slate-50/80 py-4 pl-10 pr-4 text-sm leading-7 text-zinc-700 outline-none transition duration-150 ease-out focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-white/[0.06] dark:bg-black/20 dark:text-zinc-300 dark:focus:border-indigo-400"
                      />
                    </>
                  )}
                  {copyError && (
                    <p
                      className="mt-3 text-xs text-rose-600 dark:text-rose-400"
                      role="status"
                    >
                      {copyError}
                    </p>
                  )}
                </blockquote>
              </article>
              <article className={`result-sop ${panelClass} overflow-hidden`}>
                <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
                  <div className="flex size-9 items-center justify-center rounded-xl border border-cyan-400/15 bg-cyan-400/10 text-cyan-700 dark:text-cyan-300">
                    <Database aria-hidden="true" size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className={`text-sm font-semibold ${headingClass}`}>
                      Điều khoản SOP trích xuất
                    </h3>
                    <p className={`mt-0.5 text-xs ${secondaryClass}`}>
                      Quy trình liên quan từ Supabase Vector DB
                    </p>
                  </div>
                  <span className={`${statusBadgeClass} whitespace-nowrap border border-zinc-200 bg-zinc-100 text-[11px] font-medium text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300`}>
                    {isLoading ? "Đang tải..." : `${viewResult.retrieved_sop.length} điều khoản`}
                  </span>
                </div>

                {isLoading ? (
                  <div className="space-y-3 border-t px-5 py-5 dark:border-white/[0.07]" aria-label="Đang tải điều khoản SOP">
                    {[1, 2, 3].map((item) => (
                      <div key={item} className="space-y-2">
                        <div className="dashboard-skeleton h-4 w-1/3 rounded" />
                        <div className="dashboard-skeleton h-4 w-full rounded" />
                      </div>
                    ))}
                  </div>
                ) : viewResult.retrieved_sop.length > 0 ? (
                  <div className={`divide-y border-t ${subtleBorderClass} divide-zinc-200 dark:divide-white/[0.07]`}>
                    {viewResult.retrieved_sop.map((item, index) => (
                      <details
                        key={`${item.policy_id}-${index}`}
                        className="group px-5 py-1 sm:px-6"
                        open={index === 0}
                      >
                        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-purple-500/50 [&::-webkit-details-marker]:hidden">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-[10px] font-semibold text-zinc-500 dark:border-white/[0.06] dark:bg-white/[0.04] dark:text-zinc-400">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm font-semibold ${headingClass}`}>
                              {item.policy_id}
                            </span>
                            <span className={`mt-0.5 block text-[11px] ${secondaryClass}`}>
                              {item.category
                                ? categoryLabels[item.category] ??
                                  item.category.replaceAll("_", " ")
                                : "Chính sách liên quan"}
                              {typeof item.similarity_score === "number" &&
                                ` · Độ tương đồng ${(item.similarity_score * 100).toFixed(0)}%`}
                            </span>
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className="shrink-0 text-zinc-400 transition-transform duration-200 group-open:rotate-180"
                            size={17}
                          />
                        </summary>
                        <p className={`pb-4 pl-11 text-sm leading-6 ${secondaryClass}`}>
                          {item.content}
                        </p>
                      </details>
                    ))}
                  </div>
                ) : (
                  <p className={`border-t px-5 py-4 text-sm ${subtleBorderClass} ${secondaryClass}`}>
                    Không tìm thấy điều khoản SOP phù hợp cho phản hồi này.
                  </p>
                )}
              </article>
              </div>

              <div className="result-right-column lg:col-span-5 flex flex-col gap-4 min-w-0">
                <article className={`result-incident ${panelClass} p-5 sm:p-6`}>
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-8 items-center justify-center rounded-xl border border-amber-400/15 bg-amber-400/10 text-amber-600 dark:text-amber-300">
                      <ClipboardList aria-hidden="true" size={16} />
                    </div>
                    <h3 className={`text-sm font-semibold ${headingClass}`}>
                      Tóm tắt sự cố
                    </h3>
                  </div>
                  {viewResult.issue_summary ? (
                    <p className={`mt-4 text-sm leading-7 ${secondaryClass}`}>
                      {viewResult.issue_summary}
                    </p>
                  ) : (
                    <div className="mt-5 space-y-2" aria-label="Đang tải tóm tắt sự cố">
                      <div className="dashboard-skeleton h-4 w-full rounded" />
                      <div className="dashboard-skeleton h-4 w-4/5 rounded" />
                    </div>
                  )}
                </article>

                <article className={`result-solution ${panelClass} p-5 sm:p-6`}>
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-8 items-center justify-center rounded-xl border border-emerald-400/15 bg-emerald-400/10 text-emerald-600 dark:text-emerald-300">
                      <Check aria-hidden="true" size={17} />
                    </div>
                    <h3 className={`text-sm font-semibold ${headingClass}`}>
                      Hướng giải pháp đề xuất
                    </h3>
                  </div>
                  {isLoading ? (
                    <div className="mt-5 space-y-3" aria-label="Đang tải hướng giải pháp">
                      {[1, 2, 3].map((step) => (
                        <div key={step} className="flex items-center gap-3">
                          <div className="dashboard-skeleton size-5 rounded-full" />
                          <div className="dashboard-skeleton h-4 flex-1 rounded" />
                        </div>
                      ))}
                    </div>
                  ) : viewResult.proposed_solution.length > 0 ? (
                    <ol className="mt-4 space-y-3">
                      {viewResult.proposed_solution.map((step, index) => (
                        <li
                          key={`${index}-${step}`}
                          className={`flex gap-3 text-sm leading-6 ${secondaryClass}`}
                        >
                          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-emerald-500/15 bg-emerald-500/10 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {index + 1}
                          </span>
                          {step}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className={`mt-4 text-sm ${secondaryClass}`}>
                      Chưa có giải pháp được đề xuất.
                    </p>
                  )}
                </article>

              <article className={`result-agent ${panelClass} p-5 sm:p-6`}>
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-xl border border-violet-400/15 bg-violet-500/10 text-violet-600 dark:text-violet-300">
                    <Sparkles aria-hidden="true" size={16} />
                  </div>
                  <div>
                    <h3 className={`text-sm font-semibold ${headingClass}`}>
                      Nhật ký Agent
                    </h3>
                    <p className={`mt-0.5 text-xs ${secondaryClass}`}>
                      Các bước thực hiện, tra cứu và tự kiểm duyệt
                    </p>
                  </div>
                </div>
                {!isLoading && viewResult.agent_steps.length > 0 ? (
                  <ol className="mt-4 space-y-3">
                    {viewResult.agent_steps.map((step, index) => (
                      <li
                        key={`${step.step}-${index}`}
                        className="flex items-start gap-3"
                      >
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-violet-500/15 bg-violet-500/10 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-sm font-medium ${headingClass}`}>
                              {agentStepLabels[step.step] ?? step.step}
                            </span>
                            <span className={`${statusBadgeClass} whitespace-nowrap border border-zinc-200 bg-zinc-100 text-[10px] font-medium text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300`}>
                              {agentStatusLabels[step.status] ?? step.status}
                            </span>
                          </div>
                          <p className={`mt-1 text-xs leading-5 ${secondaryClass}`}>
                            {step.detail}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  isLoading ? (
                    <div className="mt-5 space-y-3" aria-label="Đang tải nhật ký Agent">
                      {[1, 2].map((step) => (
                        <div key={step} className="flex items-center gap-3">
                          <div className="dashboard-skeleton size-6 rounded-full" />
                          <div className="dashboard-skeleton h-4 flex-1 rounded" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={`mt-4 text-sm ${secondaryClass}`}>
                      Kết quả này chưa có nhật ký Agent.
                    </p>
                  )
                )}
              </article>
              </div>

              {isLoading && (
                <div
                  className="result-progress w-full lg:col-span-full"
                  role="progressbar"
                  aria-label="Tiến độ phân tích phản hồi"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                >
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400 transition-[width] duration-150 ease-out"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <p className={`mt-2 text-right text-xs font-medium ${secondaryClass}`}>
                    {Math.round(progress)}%
                  </p>
                </div>
              )}

              </div>

              <p className={`result-complete flex items-center justify-center gap-1.5 py-1 text-[11px] ${secondaryClass}`}>
                <Check aria-hidden="true" size={13} />
                Phân tích hoàn tất · Đề xuất hỗ trợ nhân viên chăm sóc khách hàng
              </p>
            </div>
          ) : (
            <div
              className={`${panelClass} glass-panel flex min-h-[560px] flex-col items-center justify-center border-dashed bg-white/60 px-6 py-12 text-center dark:bg-zinc-900/35`}
            >
              <div className="relative flex size-16 items-center justify-center rounded-2xl border border-purple-400/20 bg-gradient-to-br from-indigo-500/10 to-pink-500/10 text-purple-600 shadow-[0_0_32px_rgba(168,85,247,0.08)] dark:text-purple-300">
                <Sparkles aria-hidden="true" size={26} />
                <span className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-white bg-purple-400 dark:border-zinc-900" />
              </div>
              <p className="mt-6 text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
                Trợ lý AI chăm sóc khách hàng
              </p>
              <h2 className={`mt-2 text-xl font-semibold tracking-tight ${headingClass}`}>
                Chưa có dữ liệu
              </h2>
              <p className={`mt-2 max-w-md text-sm leading-6 ${secondaryClass}`}>
                Vui lòng nhập phản hồi và nhấn Phân tích phản hồi.
              </p>
              <div className="mt-8 grid w-full max-w-md grid-cols-3 gap-3">
                {[
                  { label: "Phân loại", icon: BadgeCheck },
                  { label: "Đề xuất", icon: Send },
                  { label: "Đối chiếu SOP", icon: Database },
                ].map(({ label, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex flex-col items-center gap-2 rounded-2xl border border-zinc-200 bg-white/60 px-2 py-3 dark:border-white/[0.07] dark:bg-white/[0.025]"
                  >
                    <Icon
                      aria-hidden="true"
                      className="text-indigo-500 dark:text-indigo-300"
                      size={17}
                    />
                    <span className={`text-[10px] font-medium sm:text-xs ${secondaryClass}`}>
                      {label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {sopOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/65"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSopOpen(false);
          }}
        >
          <aside
            aria-labelledby="sop-manager-title"
            aria-modal="true"
            className="ml-auto flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-zinc-900"
            role="dialog"
          >
            <header className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4 dark:border-white/10 sm:px-6">
              <div>
                <h2 id="sop-manager-title" className={`text-lg font-semibold ${headingClass}`}>
                  Quản lý SOP
                </h2>
                <p className={`mt-1 text-xs ${secondaryClass}`}>
                  Xem và thêm nhanh quy định cho hệ thống tra cứu.
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng quản lý SOP"
                onClick={() => setSopOpen(false)}
                className="inline-flex size-9 items-center justify-center rounded-xl border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/[0.06]"
              >
                <X aria-hidden="true" size={16} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <form onSubmit={handleSopSubmit} className="space-y-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/40 p-4 dark:border-indigo-400/20 dark:bg-indigo-500/5">
                <h3 className={`text-sm font-semibold ${headingClass}`}>
                  {editingSopId === null
                    ? "Thêm quy định SOP mới"
                    : "Chỉnh sửa quy định SOP"}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    <span>Danh mục</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {[
                        ["van_chuyen", "Vận chuyển"],
                        ["bao_hanh", "Bảo hành"],
                        ["doi_tra", "Đổi trả"],
                        ["thanh_toan", "Thanh toán"],
                        ["khieu_nai", "Khiếu nại"],
                      ].map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() =>
                            setSopForm((current) => ({
                              ...current,
                              category: value,
                            }))
                          }
                          className={`min-h-8 rounded-xl border px-2.5 py-1.5 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${
                            sopForm.category === value
                              ? "border-indigo-400/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200"
                              : "border-zinc-200 bg-white/80 text-zinc-600 hover:border-indigo-300/60 dark:border-white/10 dark:bg-zinc-950/70 dark:text-zinc-300"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Tiêu đề
                    <input
                      required
                      value={sopForm.title}
                      onChange={(event) =>
                        setSopForm((current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                      placeholder="Ví dụ: Xử lý đơn giao trễ"
                      className="mt-1.5 min-h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-normal outline-none placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-white/10 dark:bg-zinc-950"
                    />
                  </label>
                </div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Nội dung quy định
                  <textarea
                    required
                    rows={5}
                    value={sopForm.content}
                    onChange={(event) =>
                      setSopForm((current) => ({
                        ...current,
                        content: event.target.value,
                      }))
                    }
                    placeholder="Mô tả quy trình, điều kiện và hướng xử lý..."
                    className="mt-1.5 w-full resize-y rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm font-normal leading-6 outline-none placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-white/10 dark:bg-zinc-950"
                  />
                </label>
                <div className="flex justify-end">
                  {editingSopId !== null && (
                    <button
                      type="button"
                      onClick={cancelEditingSop}
                      className="mr-2 inline-flex min-h-10 items-center rounded-xl border border-zinc-200 px-4 py-2.5 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                    >
                      Hủy sửa
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={sopSubmitting}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sopSubmitting ? (
                      <LoaderCircle aria-hidden="true" className="animate-spin" size={15} />
                    ) : (
                      <Check aria-hidden="true" size={15} />
                    )}
                    {sopSubmitting
                      ? "Đang lưu..."
                      : editingSopId === null
                        ? "Thêm SOP"
                        : "Cập nhật SOP"}
                  </button>
                </div>
              </form>

              {sopsError && (
                <p className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs leading-5 text-rose-700 dark:text-rose-300" role="alert">
                  {sopsError}
                </p>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <h3 className={`text-sm font-semibold ${headingClass}`}>
                  SOP hiện hành ({sops.filter((sop) =>
                    `${sop.title} ${sop.category} ${sop.sop_code ?? ""}`
                      .toLowerCase()
                      .includes(sopSearch.trim().toLowerCase()),
                  ).length})
                </h3>
                <div className="flex items-center gap-2">
                  <label className="relative block">
                    <span className="sr-only">Tìm kiếm SOP</span>
                    <Search
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                      size={14}
                    />
                    <input
                      value={sopSearch}
                      onChange={(event) => setSopSearch(event.target.value)}
                      placeholder="Tìm tiêu đề hoặc danh mục..."
                      className="h-9 w-52 rounded-xl border border-zinc-200 bg-white pl-9 pr-3 text-xs outline-none placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-white/10 dark:bg-zinc-950"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadSops()}
                    disabled={sopsLoading}
                    className="text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-300"
                  >
                    Làm mới
                  </button>
                </div>
              </div>

              {sopsLoading ? (
                <div className="mt-3 space-y-3">
                  {[1, 2, 3].map((item) => (
                    <div key={item} className="dashboard-skeleton h-24 rounded-2xl" />
                  ))}
                </div>
              ) : sops.filter((sop) =>
                `${sop.title} ${sop.category} ${sop.sop_code ?? ""}`
                  .toLowerCase()
                  .includes(sopSearch.trim().toLowerCase()),
              ).length > 0 ? (
                <div className="mt-3 space-y-3">
                  {sops
                    .filter((sop) =>
                      `${sop.title} ${sop.category} ${sop.sop_code ?? ""}`
                        .toLowerCase()
                        .includes(sopSearch.trim().toLowerCase()),
                    )
                    .map((sop) => (
                    <article
                      key={sop.id}
                      className="group rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-300/50 hover:shadow-lg hover:shadow-indigo-500/5 dark:border-white/10 dark:bg-white/[0.025] dark:hover:border-indigo-400/30"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className={`text-sm font-semibold ${headingClass}`}>{sop.title}</h4>
                            <span className="rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-zinc-500 dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-400">
                              {sop.sop_code ?? `SOP-${sop.id}`}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`${statusBadgeClass} whitespace-nowrap border text-[10px] font-semibold ${
                              sop.category === "van_chuyen"
                                ? "border-sky-400/20 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                : sop.category === "bao_hanh"
                                  ? "border-violet-400/20 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                                  : sop.category === "doi_tra"
                                    ? "border-amber-400/20 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                    : sop.category === "thanh_toan"
                                      ? "border-cyan-400/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300"
                                      : "border-rose-400/20 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {categoryLabels[sop.category] ?? sop.category}
                          </span>
                          <button
                            type="button"
                            aria-label={`Sửa SOP ${sop.title}`}
                            onClick={() => startEditingSop(sop)}
                            className="inline-flex size-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 transition hover:border-indigo-400/50 hover:bg-indigo-500/10 hover:text-indigo-600 dark:border-white/10 dark:text-zinc-400 dark:hover:text-indigo-300"
                          >
                            <Edit3 aria-hidden="true" size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Xóa SOP ${sop.title}`}
                            onClick={() => void deleteSop(sop)}
                            className="inline-flex size-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 transition hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-600 dark:border-white/10 dark:text-zinc-400 dark:hover:text-rose-300"
                          >
                            <Trash2 aria-hidden="true" size={14} />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSopIds((current) => {
                            const next = new Set(current);
                            const key = String(sop.id);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          })
                        }
                        className={`mt-2 w-full text-left text-xs leading-5 ${secondaryClass}`}
                      >
                        <span
                          className={
                            expandedSopIds.has(String(sop.id))
                              ? "whitespace-pre-wrap"
                              : "line-clamp-2"
                          }
                        >
                        {sop.content}
                        </span>
                      </button>
                    </article>
                    ))}
                </div>
              ) : (
                <p className={`py-8 text-center text-sm ${secondaryClass}`}>
                  {sopSearch.trim()
                    ? "Không tìm thấy SOP phù hợp."
                    : "Chưa có quy định SOP nào."}
                </p>
              )}
            </div>
          </aside>
        </div>
      )}

      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/65 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistoryOpen(false);
          }}
        >
          <section
            aria-labelledby="analysis-history-title"
            aria-modal="true"
            className="flex max-h-[min(85vh,760px)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-zinc-900"
            role="dialog"
          >
            <header className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4 dark:border-white/10 sm:px-6">
              <div>
                <h2
                  className={`text-lg font-semibold ${headingClass}`}
                  id="analysis-history-title"
                >
                  Lịch sử phân tích
                </h2>
                <p className={`mt-1 text-xs ${secondaryClass}`}>
                  10 ticket gần nhất đã lưu trên Supabase
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng lịch sử phân tích"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 dark:border-white/10 dark:hover:bg-white/[0.06]"
                onClick={() => setHistoryOpen(false)}
              >
                <X aria-hidden="true" size={16} />
              </button>
            </header>

            <div className="grid grid-cols-2 gap-3 border-b border-zinc-200 px-5 py-4 dark:border-white/10 sm:grid-cols-4 sm:px-6">
              {[
                {
                  label: "Tổng case",
                  value: analyticsLoaded
                    ? analytics.total_cases.toLocaleString("vi-VN")
                    : "—",
                },
                {
                  label: "Trung bình",
                  value: analyticsLoaded
                    ? formatExecutionTime(analytics.avg_latency_ms)
                    : "—",
                },
                {
                  label: "Phù hợp",
                  value: analyticsLoaded
                    ? analytics.like_count.toLocaleString("vi-VN")
                    : "—",
                },
                {
                  label: "Chưa phù hợp",
                  value: analyticsLoaded
                    ? analytics.dislike_count.toLocaleString("vi-VN")
                    : "—",
                },
              ].map(({ label, value }) => (
                <div
                  key={label}
                  className="rounded-2xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <p className={`text-[11px] ${secondaryClass}`}>{label}</p>
                  <p className={`mt-1 text-sm font-semibold ${headingClass}`}>
                    {value}
                  </p>
                </div>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {analyticsError && (
                <div
                  className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/25 bg-rose-500/5 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
                  role="alert"
                >
                  <span>{analyticsError}</span>
                  <button
                    type="button"
                    className="cursor-pointer font-semibold underline underline-offset-2"
                    onClick={() => void loadAnalytics()}
                  >
                    Thử lại
                  </button>
                </div>
              )}
              {analyticsLoading && !analyticsLoaded ? (
                <p className={`py-10 text-center text-sm ${secondaryClass}`}>
                  Đang tải lịch sử phân tích...
                </p>
              ) : analytics.recent_logs.length > 0 ? (
                <ol className="space-y-3">
                  {analytics.recent_logs.map((log) => (
                    <li
                      key={`${log.log_id}-${log.id}`}
                      className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-white/[0.025]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`${statusBadgeClass} border border-indigo-400/20 bg-indigo-500/10 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300`}>
                          {categoryLabels[log.intent] ?? log.intent}
                        </span>
                        <span className={`text-[11px] ${secondaryClass}`}>
                          {new Date(log.created_at).toLocaleString("vi-VN")}
                          {" · "}
                          {formatExecutionTime(log.execution_time_ms)}
                        </span>
                      </div>
                      <p className={`mt-3 whitespace-pre-wrap break-words text-sm leading-6 ${headingClass}`}>
                        {log.customer_query}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={`py-10 text-center text-sm ${secondaryClass}`}>
                  {analyticsLoading
                    ? "Đang tải lịch sử phân tích..."
                    : "Chưa có lịch sử phân tích."}
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {(error || feedbackToast) && (
        <div className="toast-container fixed bottom-4 right-4 z-50 flex flex-col gap-2 px-4 pointer-events-none sm:px-0">
          {error && (
            <div className="toast-item pointer-events-auto w-full break-words animate-in slide-in-from-bottom-2 rounded-2xl border border-rose-400/25 bg-white p-4 text-zinc-800 shadow-[0_12px_40px_rgba(0,0,0,0.18)] dark:bg-zinc-900 dark:text-zinc-100">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-300">
                  <AlertCircle aria-hidden="true" size={17} />
                </span>
                <p className="min-w-0 flex-1 break-words text-sm leading-6" role="alert">
                  {error}
                </p>
                <button
                  type="button"
                  aria-label="Đóng thông báo lỗi"
                  onClick={() => setError("")}
                  className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-400 transition duration-150 ease-out hover:bg-zinc-100 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 dark:hover:bg-white/10 dark:hover:text-zinc-200"
                >
                  <X aria-hidden="true" size={16} />
                </button>
              </div>
            </div>
          )}
          {feedbackToast && (
            <div
              className={`toast-item pointer-events-auto w-full break-words animate-in slide-in-from-bottom-2 rounded-2xl border px-4 py-3 text-sm font-medium shadow-xl ${
                feedbackToast.isError
                  ? "border-rose-400/30 bg-white/95 text-rose-700 dark:bg-zinc-900/95 dark:text-rose-300"
                  : "border-emerald-400/30 bg-white/95 text-emerald-700 dark:bg-zinc-900/95 dark:text-emerald-300"
              }`}
              role={feedbackToast.isError ? "alert" : "status"}
              aria-live="polite"
            >
              {feedbackToast.message}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
