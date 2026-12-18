# Trợ Lý CSKH AI

Trợ Lý CSKH AI hỗ trợ nhân viên phân tích phản hồi khách hàng, tra cứu đơn hàng và SOP, rồi đề xuất hướng xử lý cùng bản nháp trả lời. Nội dung do AI tạo cần được nhân viên rà soát trước khi gửi.

Giao diện trên nhánh `main` theo phong cách **Blueprint Workbench**: bố cục bàn làm việc, đường lưới và các chi tiết blueprint, hỗ trợ Light Mode và Dark Mode.

## Demo

- **Giao diện:** [Agentic RAG CSKH](https://agentic-rag-customer-support-rho.vercel.app) — Vercel.
- **API và Swagger:** [Backend API](https://agentic-rag-customer-support-production.up.railway.app/docs) — Railway.

## Kiến trúc và công nghệ

```mermaid
flowchart LR
    U[Nhân viên CSKH] --> FE[Next.js / React trên Vercel]
    FE -->|X-API-Key| API[FastAPI trên Railway]
    API --> G[Guardrail và Supabase cache]
    G --> C[Phân loại ý định bằng Groq]
    C --> O[Tra cứu đơn hàng khi cần]
    C --> R[Truy xuất SOP]
    R --> E[Gemini Embedding]
    E --> DB[(Supabase PostgreSQL / pgvector)]
    O --> A[Đề xuất, dự thảo và Critic]
    DB --> A
    A --> API
    API --> FE
```

Sau khi kiểm tra guardrail và cache, backend phân loại phản hồi. Tra cứu đơn hàng và truy xuất SOP có thể chạy song song; hệ thống sau đó tạo đề xuất, bản nháp và bước Critic trước khi trả kết quả.

| Thành phần | Công nghệ / vai trò |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Backend | Python 3.12, FastAPI, Uvicorn |
| Sinh nội dung | Groq API; danh sách model được cấu hình trong backend |
| Embedding | Google Gemini `gemini-embedding-001`, vector 768 chiều |
| Tìm kiếm và lưu trữ | Supabase PostgreSQL + pgvector; RPC `match_sop_hybrid` kết hợp ngữ nghĩa và từ khóa |
| Triển khai | Frontend trên Vercel; Backend trên Railway, dùng `backend/Dockerfile` |

## Tính năng chính

- Phân tích một phản hồi hoặc xử lý dữ liệu CSV theo lô.
- Dùng `Ctrl + Enter` hoặc `Cmd + Enter` để chạy phân tích đơn lẻ; không kích hoạt khi đang focus một trường nhập khác hoặc khi modal đang mở.
- Phân loại sự cố và mức độ khẩn cấp; tra cứu đơn hàng khi luồng xử lý cần thông tin này.
- Tìm điều khoản SOP liên quan bằng Gemini Embedding và Supabase hybrid search.
- Đề xuất hướng xử lý, tạo bản nháp phản hồi và tự kiểm duyệt Critic bằng tiếng Việt.
- Lưu cache kết quả và nhật ký phân tích trên Supabase; hiển thị lịch sử và thống kê.
- Quản lý SOP, sao chép/chỉnh sửa bản nháp và gửi đánh giá phản hồi.
- Light Mode, Dark Mode và giao diện Blueprint Workbench.

## Cấu trúc repository

```text
.
├── .github/workflows/ci.yml       # Kiểm tra cú pháp Python, lint/build frontend
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── agents/                # Phân loại, tra cứu và tư vấn
│       ├── api/                   # Endpoint phân tích, SOP, feedback, analytics
│       ├── core/                  # Cấu hình, bảo mật và logging
│       ├── rag/                   # Truy xuất SOP
│       └── services/              # Groq, Supabase, cache và audit
├── data/
│   ├── knowledge/                 # Tài liệu SOP
│   └── processed/                 # Dữ liệu mẫu
├── database/                      # SQL schema cho Supabase
├── evaluation/                    # Golden dataset và evaluator
├── frontend/
│   ├── app/                       # Trang và giao diện Next.js
│   ├── Dockerfile
│   ├── package.json
│   └── package-lock.json
├── scripts/
│   └── ingest_sop_to_supabase.py  # Cập nhật embedding SOP hiện có
├── .dockerignore
├── .env.example
├── .gitignore
├── docker-compose.yml
└── README.md
```

## Cấu hình môi trường

Backend đọc `.env` ở thư mục gốc. Tạo bản local từ mẫu:

```powershell
Copy-Item .env.example .env
```

Trên macOS/Linux: `cp .env.example .env`. Điền các giá trị phù hợp; không commit `.env` hoặc khóa thật.

| Biến | Mục đích |
|---|---|
| `GROQ_API_KEY` | API key cho phân loại và sinh nội dung |
| `GEMINI_API_KEY` | Google AI Studio API key cho embedding |
| `EMBEDDING_DIMENSIONS` | Số chiều vector, hiện dùng `768` |
| `SUPABASE_URL` | URL dự án Supabase |
| `SUPABASE_KEY` | Khóa Supabase mà backend sử dụng |
| `APP_API_KEY` | Backend xác thực request qua header `X-API-Key` |
| `FRONTEND_URL` | Origin frontend, ví dụ `http://localhost:3000` |
| `ALLOWED_ORIGINS` | Danh sách origin bổ sung, phân cách bằng dấu phẩy |
| `PORT` | Cổng backend; mặc định local là `7860` |

Frontend cần các biến sau trong `frontend/.env.local` khi chạy local:

```env
NEXT_PUBLIC_API_URL=http://localhost:7860
NEXT_PUBLIC_API_KEY=replace_with_the_same_value_as_APP_API_KEY
```

Frontend có fallback URL `http://localhost:8000`, còn backend trong repository mặc định chạy ở cổng `7860`; vì vậy cần đặt `NEXT_PUBLIC_API_URL` như trên khi chạy local và cấu hình URL Railway trên Vercel.

`NEXT_PUBLIC_API_KEY` được gửi tới trình duyệt nên người dùng có thể xem được; không đặt secret quản trị hoặc khóa Supabase tại biến `NEXT_PUBLIC_*`. Khóa này không thay thế xác thực người dùng.

## Chuẩn bị Supabase

Trước khi phân tích, áp dụng các SQL script trong `database/` vào dự án Supabase để tạo/cấu hình RAG/SOP, đơn hàng, analytics và feedback:

- `supabase_rag_v2.sql`
- `supabase_orders.sql`
- `supabase_analytics.sql`
- `supabase_feedback_human_in_loop.sql`

Backend cần quyền truy cập Supabase và các dòng SOP trong bảng vector.

Để tính lại embedding cho các SOP **đã có** trong bảng `sop_vectors`:

```powershell
python scripts/ingest_sop_to_supabase.py
```

Script này cập nhật embedding qua Gemini API; nó không nạp tài liệu SOP từ các tệp local vào bảng.

## Chạy local

Cần Python 3.12, Node.js 22 và npm. Trước tiên cấu hình `.env` và Supabase như trên.

### Backend

Tại thư mục gốc, tạo và kích hoạt môi trường ảo, sau đó cài dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 7860
```

Trên macOS/Linux, thay lệnh kích hoạt bằng `source .venv/bin/activate`.

### Frontend

Trong terminal khác:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000). Đảm bảo `NEXT_PUBLIC_API_KEY` khớp với `APP_API_KEY` và `NEXT_PUBLIC_API_URL` trỏ đến backend.

### Chạy bằng Docker Compose

Sau khi tạo `.env` và cấu hình các dịch vụ cần thiết, chạy tại thư mục gốc:

```powershell
docker compose up --build
```

Frontend sẽ phục vụ cổng `3000`, backend cổng `7860` theo cấu hình mặc định.

## Triển khai

- **Vercel:** đặt Root Directory là `frontend`, cấu hình `NEXT_PUBLIC_API_URL` trỏ đến URL Railway và `NEXT_PUBLIC_API_KEY` khớp với `APP_API_KEY` của backend.
- **Railway:** đặt Root Directory là `backend` để Railway dùng `backend/Dockerfile`. Cấu hình các biến backend ở trên; đặt `FRONTEND_URL` thành domain Vercel. Railway cung cấp `PORT` khi chạy production.
- Nhánh hiện tại không có `vercel.json`, `railway.json` hoặc `Procfile`; các bước trên dùng cấu hình build/root directory của nền tảng và Dockerfile backend.

## Kiểm tra

Workflow GitHub Actions chạy kiểm tra cú pháp Python, ESLint và production build của frontend. Có thể chạy frontend checks local:

```powershell
Set-Location frontend
npm run lint
npm run build
```
