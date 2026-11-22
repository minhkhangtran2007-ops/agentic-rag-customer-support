# Trợ Lý CSKH AI — CSKH Smart RAG Engine

Hệ thống phân tích, phân loại sự cố, trích xuất quy trình vận hành chuẩn (SOP) và đề xuất hướng xử lý khiếu nại khách hàng. Ứng dụng kết hợp giao diện web, API AI và kho tri thức để hỗ trợ nhân viên chăm sóc khách hàng phản hồi nhất quán, có căn cứ.

> Đây là công cụ hỗ trợ ra quyết định. Nhân viên CSKH cần rà soát đề xuất và nội dung phản hồi trước khi gửi cho khách hàng.

## Mục lục

- [Tổng quan kiến trúc](#tổng-quan-kiến-trúc)
- [Công nghệ sử dụng](#công-nghệ-sử-dụng)
- [Tính năng nổi bật](#tính-năng-nổi-bật)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Yêu cầu môi trường](#yêu-cầu-môi-trường)
- [Cấu hình môi trường](#cấu-hình-môi-trường)
- [Hướng dẫn khởi chạy](#hướng-dẫn-khởi-chạy)
- [API phân tích](#api-phân-tích)
- [Ghi chú vận hành](#ghi-chú-vận-hành)

## Tổng quan kiến trúc

```mermaid
flowchart LR
    U[Nhân viên CSKH] --> FE[Next.js Dashboard]
    FE -->|POST /api/v1/analyze| API[FastAPI]
    API --> CACHE[Supabase Hybrid Cache]
    CACHE -->|Cache miss| CLASSIFIER[Classifier Agent]
    CLASSIFIER --> RAG[SOP Retriever]
    RAG -->|Embedding và vector search| DB[(Supabase pgvector)]
    RAG --> ADVISOR[Advisor Agent]
    ADVISOR --> LLM[Groq Cloud API]
    ADVISOR --> FALLBACK[Ollama dự phòng]
    ADVISOR --> API
    API --> FE
```

Luồng phân tích một phản hồi:

1. Backend kiểm tra cache theo nội dung phản hồi.
2. Khi cache miss, Classifier Agent xác định nhóm sự cố, mức độ ưu tiên và tóm tắt.
3. SOP Retriever tạo embedding truy vấn và tìm các điều khoản liên quan trong Supabase.
4. Advisor Agent kết hợp phản hồi, kết quả phân loại và SOP để đề xuất hướng xử lý cùng bản nháp trả lời.
5. Backend lưu kết quả để tái sử dụng cho yêu cầu tương tự.

## Công nghệ sử dụng

| Thành phần | Công nghệ |
|---|---|
| Backend API | FastAPI, Python 3.12, Uvicorn |
| Logging | Loguru, JSON structured logs |
| Điều phối mô hình ngôn ngữ | Groq Cloud API; danh sách ba model cố định theo thứ tự ưu tiên |
| Dự phòng và tạo embedding | Ollama qua HTTP API, model embedding `nomic-embed-text` |
| Vector database và cache | Supabase, PostgreSQL/pgvector, Hybrid Cache |
| Frontend | Next.js App Router, React, TypeScript |
| Giao diện | Tailwind CSS, Lucide Icons, `next-themes`, phong cách Modern AI SaaS |

> Backend thử lần lượt `openai/gpt-oss-20b`, `openai/gpt-oss-120b` và `qwen/qwen3.8-27b` cho các bước dùng Groq. Ollama được gọi qua HTTP bằng thư viện chuẩn Python, không cần cài gói Python riêng cho Ollama.

Backend dùng danh sách candidate cố định theo thứ tự trên, không truy vấn danh sách model để chọn candidate; danh sách được in ra terminal khi khởi động. Khi một model lỗi, service ghi cảnh báo và thử model tiếp theo. Các model GPT-OSS nhận `reasoning_effort=low`; các bước JSON ngắn giới hạn 300 token, còn Draft/refinement giới hạn 800 token. Luồng phân tích chỉ lấy tối đa hai SOP liên quan; Critic chỉ chạy với nội dung rủi ro hoặc confidence phân loại dưới 0.85. Cache write và audit insert chạy bằng FastAPI BackgroundTasks sau khi gửi response; các bước nền được log riêng và không nằm trong thời gian response. Thời gian thực tế vẫn phụ thuộc mạng, tải Groq, Ollama và Supabase; không thể đảm bảo một ngưỡng latency cố định. Groq client và Supabase client được chia sẻ để tránh khởi tạo lặp lại. Backend thử warm-up embedding `nomic-embed-text` khi khởi động; nếu Ollama chưa sẵn sàng, ghi warning và tiếp tục khởi chạy.

## Tính năng nổi bật

- **Phân loại phản hồi:** nhận diện nhóm sự cố như vận chuyển, chất lượng sản phẩm, thái độ phục vụ và khủng hoảng; đánh giá mức độ ưu tiên.
- **Tư vấn có căn cứ:** truy xuất các điều khoản SOP phù hợp từ Supabase Vector DB trước khi tạo đề xuất.
- **Bản nháp phản hồi:** tạo kế hoạch xử lý 3–4 bước ngắn gọn cùng nội dung trả lời khách hàng để nhân viên rà soát và sử dụng.
- **Hybrid Cache:** tái sử dụng kết quả đã phân tích để giảm số lần gọi mô hình. Mức latency cache hit có thể thấp hơn đáng kể; số liệu tham khảo khoảng 7,5 giây xuống dưới 50 ms tùy môi trường, mạng và trạng thái cache, không phải cam kết thời gian phản hồi.
- **Dashboard Bento Grid:** hiển thị tốc độ, cache, nhóm sự cố, mức độ khẩn cấp, hướng xử lý và SOP.
- **Sáng/Tối/Theo hệ thống:** hỗ trợ đổi giao diện với `next-themes`.
- **Dữ liệu mẫu:** cung cấp các tình huống thử nhanh để kiểm tra luồng phân tích.

## Cấu trúc dự án

```text
DoAnMonChinhThuc/
├── backend/
│   ├── Dockerfile                 # Image backend Python 3.12
│   ├── requirements.txt           # Phụ thuộc Python đang dùng
│   └── app/
│       ├── agents/                # Classifier, Intent, Advisor
│       ├── api/                   # Các endpoint FastAPI
│       ├── core/                  # Cấu hình và biến môi trường
│       ├── rag/                   # Truy xuất SOP
│       └── services/              # LLM và cache
├── data/
│   └── knowledge/                 # Tài liệu SOP nguồn
├── frontend/
│   ├── app/                       # Next.js App Router
│   ├── Dockerfile                 # Image frontend production
│   └── package.json
├── scripts/                       # Tiện ích nạp và xử lý dữ liệu
├── database/                      # Migration/schema Supabase
├── .dockerignore
├── docker-compose.yml
└── README.md
```

## Yêu cầu môi trường

- Python **3.12** (khuyến nghị, tương thích cấu hình Docker hiện tại).
- Node.js phiên bản LTS và npm.
- Tài khoản Groq có API key và model được phép sử dụng.
- Dự án Supabase đã cấu hình bảng cache và bảng vector SOP.
- Ollama đang chạy với model `nomic-embed-text` để tạo embedding truy vấn. Backend cũng dùng Ollama làm phương án dự phòng nếu Groq không khả dụng.

## Cấu hình môi trường

Tạo file `.env` tại thư mục gốc dự án — backend đọc cấu hình từ vị trí này:

```env
GROQ_API_KEY=your_groq_api_key
FRONTEND_URL=http://localhost:3000
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your_supabase_key
OLLAMA_ENDPOINT=http://localhost:11434
LOCAL_MODEL_NAME=qwen2.5:3b
APP_API_KEY=replace_with_a_long_random_api_key
NEXT_PUBLIC_API_KEY=replace_with_a_long_random_api_key
```

`OLLAMA_ENDPOINT` và `LOCAL_MODEL_NAME` có giá trị mặc định trong mã; nên khai báo rõ để dễ quản lý môi trường. Tất cả role dùng danh sách candidate chung được khởi tạo trong `llm_service.py`.
`APP_API_KEY` và `NEXT_PUBLIC_API_KEY` phải dùng cùng một giá trị; Frontend gửi khóa qua header `X-API-Key` cho các API nghiệp vụ. Không commit khóa thật vào repository.
`FRONTEND_URL` là origin bổ sung được phép gọi API; `http://localhost:3000` luôn được cho phép. API phân tích giới hạn 20 yêu cầu mỗi phút trên mỗi địa chỉ IP. Groq client dùng timeout 15 giây và không retry ở SDK. Khi một model Groq lỗi, service ghi cảnh báo và thử model tiếp theo; `call_llm` chuyển sang Ollama khi các candidate đều không khả dụng. Tool Calling cần Groq để thực hiện tra cứu; nếu Groq trả lỗi `400 tool_use_failed`, backend tra cứu mã `#\d+` trực tiếp từ câu hỏi. Ollama có timeout 6 giây cho LLM fallback và 8 giây cho embedding.
Nếu thiếu cấu hình kết nối, backend dùng khóa Groq rỗng và Supabase local tại `http://127.0.0.1:54321` với khóa placeholder không có quyền truy cập hệ thống thật. Các tích hợp sẽ không sẵn sàng cho đến khi được cấu hình; trong production hãy đặt đầy đủ credentials qua environment.

Backend xuất log JSON ra stdout với `timestamp`, `level`, `agent_name` và `execution_time_ms`. Endpoint `GET /api/v1/health` kiểm tra bảng SOP `sop_vectors` và Groq; endpoint trả HTTP 503 nếu một trong hai dịch vụ chưa sẵn sàng.

Mỗi request `POST /api/v1/analyze` ghi thời gian Guardrail, cache search, Classifier, truy xuất SOP, Advisor và tổng thời gian trước các tác vụ ghi nền. Audit insert và cache write ghi duration riêng sau response. Các giá trị giúp xác định bước chậm; timeout không đồng nghĩa với cam kết tổng request dưới ba giây, nhất là khi phải gọi model dự phòng hoặc Ollama.

`GET /api/v1/analytics` đọc trực tiếp `analysis_logs` (sắp xếp theo `created_at` giảm dần) và `analysis_feedback` để trả tổng case, latency trung bình, số lượt like/dislike và 10 phân tích gần nhất. Frontend tải thống kê khi mở trang và làm mới khi mở lịch sử; không cần tạo RPC analytics. Lịch sử có chứa nội dung khách hàng; không mở endpoint này ra Internet nếu chưa có xác thực/phân quyền.

Mỗi lần phân tích thành công (bao gồm cache hit và kết quả bị guardrail chặn) được ghi vào bảng Supabase `analysis_logs`. Tạo bảng trước khi chạy:

```sql
create table if not exists public.analysis_logs (
    id uuid primary key default gen_random_uuid(),
    raw_review text not null,
    category text not null,
    urgency text not null,
    response_draft text not null,
    execution_time_ms double precision not null,
    is_cached boolean not null,
    created_at timestamptz not null default now()
);
```

Với bảng `analysis_logs` đã tồn tại, `id` là khóa chính UUID và được dùng làm `log_id` ở API; không cần cột `log_id` riêng trong bảng này. Chạy `database/supabase_feedback_human_in_loop.sql` để tạo/cập nhật `analysis_feedback`. Backend cần quyền đọc `analysis_logs` và `analysis_feedback`, cùng quyền ghi hai bảng; không cấp quyền ghi các bảng này cho client frontend.

Giao diện cho phép nhân viên chỉnh sửa bản nháp, sao chép nội dung đã chỉnh sửa và gửi đánh giá `like`/`dislike` đến `POST /api/v1/feedback`. Payload gồm `log_id` UUID của phân tích, `rating`, `edited_response` hiện tại và `comment` tùy chọn. Backend lưu đánh giá vào bảng `analysis_feedback`; migration `database/supabase_feedback_human_in_loop.sql` tạo/cập nhật schema này và index theo `log_id`:

```sql
create table if not exists public.analysis_feedback (
    id bigint generated by default as identity primary key,
    log_id text not null,
    rating text not null check (rating in ('like', 'dislike')),
    edited_response text,
    comment text,
    created_at timestamptz not null default now()
);
```

Nếu ghi feedback vào Supabase thất bại, API trả HTTP 500 để giao diện báo lỗi thay vì hiển thị thành công giả.

Header dashboard tải số case và latency tích lũy từ Supabase khi mở trang; kết quả mới được cộng ngay trên giao diện trong khi audit log đang được ghi nền.

Không đưa khóa API hoặc thông tin xác thực thật vào Git. Chỉ chia sẻ file cấu hình mẫu đã thay giá trị bằng placeholder.

Các thư viện Python trong `requirements.txt` được rà theo import của backend, `scripts/` và công cụ đánh giá. Dự án không cài `sentence-transformers`, `numpy`, `httpx`, `requests`, LangChain hoặc SDK Ollama trực tiếp; các thư viện chuẩn Python xử lý HTTP tới Ollama.

## Hướng dẫn khởi chạy

Chạy backend và frontend trong **hai cửa sổ Terminal riêng**.

### Bước 1: Tạo môi trường ảo và cài backend

Từ thư mục gốc dự án:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
```

Nếu PowerShell chặn kích hoạt script, có thể gọi Python trong môi trường ảo trực tiếp:

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
```

Trên macOS/Linux, dùng:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

### Bước 2: Khởi động backend

Đảm bảo đã tạo `.env` ở thư mục gốc và đang bật môi trường ảo. Từ thư mục gốc dự án, chạy:

```bash
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

Nếu muốn chạy khi đang ở trong thư mục `backend`:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

API health check: [http://localhost:8000/](http://localhost:8000/). Tài liệu API tương tác: [http://localhost:8000/docs](http://localhost:8000/docs).

### Bước 3: Cài đặt frontend

Mở Terminal thứ hai:

```bash
cd frontend
npm install
```

Frontend mặc định gọi API tại `http://localhost:8000`. Có thể cấu hình URL khác bằng `NEXT_PUBLIC_API_URL` trong `frontend/.env.local`, ví dụ `NEXT_PUBLIC_API_URL=https://api.example.com`. Khi chạy frontend ngoài Docker, khai báo thêm `NEXT_PUBLIC_API_KEY` trong `frontend/.env.local`; giá trị này phải khớp `APP_API_KEY` của Backend.

### Bước 4: Khởi động frontend

Trong thư mục `frontend`:

```bash
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000) trên trình duyệt. Dashboard kiểm tra backend tại `http://localhost:8000`; cần cả hai dịch vụ đang chạy để phân tích phản hồi.

### Cách 2: Chạy bằng Docker Compose

Cài Docker Desktop (bao gồm Docker Compose), tạo file `.env` ở thư mục gốc theo mẫu ở trên, sau đó chạy từ thư mục gốc:

```bash
docker compose up --build
```

Compose dựng backend từ `backend/Dockerfile` và frontend từ `frontend/Dockerfile`. Mở [http://localhost:3000](http://localhost:3000); API backend được mở tại [http://localhost:8000](http://localhost:8000). Dừng các container bằng `Ctrl+C`, hoặc chạy `docker compose down` trong Terminal khác.

`.dockerignore` loại file bí mật `.env`, môi trường ảo, cache và frontend khỏi build context backend. Docker Compose truyền cấu hình từ `.env` vào container qua `env_file`; không đóng gói file chứa khóa vào image.

## API phân tích

### `POST /api/v1/analyze`

Request:

```json
{
  "raw_review": "Đơn hàng đã quá ngày giao dự kiến nhưng chưa có cập nhật."
}
```

Response gồm các trường chính:

| Trường | Mô tả |
|---|---|
| `category` | Mã nhóm sự cố |
| `issue_summary` | Tóm tắt vấn đề |
| `urgency_level` | Mức độ ưu tiên |
| `retrieved_sop` | Danh sách điều khoản SOP tìm được |
| `proposed_solution` | Các bước xử lý được đề xuất |
| `response_draft` | Bản nháp phản hồi khách hàng |
| `is_cached` | Kết quả được lấy từ cache hay phân tích trực tiếp |
| `execution_time_ms` | Thời gian xử lý, tính bằng mili giây |
| `log_id` | ID của bản ghi phân tích |

### `POST /api/v1/analyze/stream`

Dùng cùng request JSON như endpoint thường nhưng trả về `text/event-stream`.
Mỗi frame có dạng `data: {"type":"...","data":...}`; các loại sự kiện gồm
`cache_hit`, `classification`, `retrieval`, `draft_chunk`, `complete` và
`error`. Frontend có thể hiển thị phân loại ngay khi hoàn tất, nối từng đoạn
bản nháp từ `draft_chunk`, rồi dùng dữ liệu đầy đủ trong `complete`. Endpoint
`POST /api/v1/analyze` tiếp tục trả JSON như trước.

## Ghi chú vận hành

- API phân tích dùng Supabase để lưu cache và truy xuất SOP. Cần cấu hình đúng URL, khóa và schema tương ứng.
- Tìm kiếm SOP dùng RPC `match_sop_hybrid` trên bảng `sop_vectors`: lọc theo `category`, kết hợp Full-Text Search và cosine Vector Search bằng Reciprocal Rank Fusion (RRF). Vector dùng `nomic-embed-text` với 768 chiều.
- Nguồn SOP là `data/knowledge/sop_documents.json`; script ingest xác thực các trường `id`, `category`, `title`, `content`, `keywords`, rồi upsert theo `sop_code`. Sau khi áp dụng migration `database/supabase_rag_v2.sql`, chạy `python scripts/ingest_sop_to_supabase.py --rebuild` để xóa dữ liệu cũ và nạp lại toàn bộ SOP. Nếu không dùng `--rebuild`, dữ liệu được upsert nhưng các bản ghi cũ có mã khác vẫn còn.
- Pipeline agentic dùng danh sách `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` theo đúng thứ tự cho Classifier, Tool Calling, Draft và Critic. Các bước JSON ngắn dùng tối đa 300 token, Draft/refinement tối đa 1500 token; model GPT-OSS nhận reasoning effort thấp. Tối đa hai SOP được đưa vào ngữ cảnh. Critic chỉ nhận bản nháp và tiêu đề/nội dung SOP rút gọn, và được bỏ qua cho câu hỏi tiêu chuẩn có confidence từ 0.85 trở lên. Nếu Critic hoặc refinement lỗi, Draft ban đầu vẫn được giữ và bước tự kiểm duyệt được đánh dấu Auto-Bypass. Cache write và audit insert chạy bằng background tasks. API trả `agent_steps`; dashboard hiển thị nhật ký này. Cần cấu hình `GROQ_API_KEY`.
- Tra cứu đơn hàng dùng Tool Calling của Groq và hàm chỉ đọc `check_order_status` trong `backend/app/tools.py`. Chạy `database/supabase_orders.sql` để tạo bảng mẫu `orders`; mã đơn được chuẩn hóa bỏ dấu `#` và khoảng trắng. Nếu Groq trả lỗi HTTP 400 `tool_use_failed`, backend dùng regex `#\d+` để lấy mã đơn từ câu hỏi và gọi trực tiếp `check_order_status`. API hiện chưa có xác thực người dùng, vì vậy không mở endpoint phân tích chứa dữ liệu đơn thật ra Internet trước khi bổ sung authentication/authorization.
- Nếu Groq lỗi ở các lượt không dùng tool, backend có thể chuyển sang gọi Ollama theo cấu hình. Hãy bảo đảm Ollama và model dự phòng đã sẵn sàng nếu cần dùng cơ chế fallback.
- Có thể chạy frontend/backend bằng Docker Compose từ thư mục gốc nếu đã cấu hình biến môi trường theo `docker-compose.yml`.
- Thời gian xử lý phụ thuộc mạng, tải dịch vụ LLM, truy xuất vector và cache; số liệu hiệu năng cần được đo trên môi trường triển khai thực tế.
