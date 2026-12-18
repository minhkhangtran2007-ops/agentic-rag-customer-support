# Trợ Lý CSKH AI

Trợ Lý CSKH AI hỗ trợ nhân viên chăm sóc khách hàng phân tích phản hồi, tra cứu đơn hàng và SOP, sau đó đề xuất hướng xử lý cùng bản nháp trả lời. Nhân viên cần rà soát nội dung do AI tạo trước khi gửi cho khách.

## Giao diện nhánh hiện tại

Nhánh `feat/ui-wave-glass` sử dụng phong cách **Wave Glass**: nền sóng caustic động được dựng bằng WebGL, bề mặt liquid-glass và bảng màu đồng bộ giữa Light Mode và Dark Mode.

## Demo

- **Giao diện:** [Agentic RAG CSKH](https://agentic-rag-customer-support-rho.vercel.app) — Vercel.
- **API và Swagger:** [Backend API](https://agentic-rag-customer-support-production.up.railway.app/docs) — Railway.

## Kiến trúc và công nghệ

```mermaid
flowchart LR
    U[Nhân viên CSKH] --> FE[Next.js / React trên Vercel]
    FE -->|X-API-Key| API[FastAPI / Uvicorn trên Railway]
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

Sau guardrail và tra cứu cache, backend phân loại phản hồi. Tra cứu đơn hàng và SOP có thể chạy song song; hệ thống tạo kế hoạch xử lý, bản nháp, rồi tự kiểm duyệt theo SOP trước khi trả kết quả.

| Thành phần | Công nghệ / vai trò |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Backend | Python 3.12, FastAPI, Uvicorn |
| Sinh nội dung | Groq API; các model ứng viên được cấu hình trong backend |
| Embedding | Google Gemini `gemini-embedding-001`, vector 768 chiều |
| Tìm kiếm và lưu trữ | Supabase PostgreSQL + pgvector; RPC `match_sop_hybrid` kết hợp ngữ nghĩa và từ khóa |
| Triển khai | Frontend trên Vercel; backend trên Railway qua Dockerfile |

## Tính năng

- Phân tích phản hồi đơn lẻ hoặc tải CSV để phân tích hàng loạt; hỗ trợ xuất kết quả CSV.
- Phím tắt `Ctrl + Enter` / `Cmd + Enter` khi focus ô nhập phản hồi để chạy phân tích.
- Phân loại sự cố và mức độ khẩn cấp; tra cứu đơn hàng khi cần.
- Đối chiếu SOP bằng Gemini Embedding và Supabase hybrid search.
- Tạo đề xuất xử lý, bản nháp trả lời và tự kiểm duyệt Critic với prompt tiếng Việt.
- Tái sử dụng kết quả qua Supabase cache; xem lịch sử phân tích và thống kê.
- Quản lý SOP, chỉnh sửa/sao chép bản nháp và gửi đánh giá phản hồi.
- Nền Wave Glass động và chế độ sáng/tối.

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
│   ├── app/                       # Giao diện Next.js và nền WebGL
│   ├── public/                    # Tài nguyên tĩnh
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

Backend đọc `.env` ở thư mục gốc. Tạo file local từ mẫu:

```powershell
Copy-Item .env.example .env
```

Trên macOS/Linux dùng `cp .env.example .env`. Điền giá trị phù hợp; không commit `.env` hoặc khóa thật.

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

Frontend cần các biến sau trong `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:7860
NEXT_PUBLIC_API_KEY=replace_with_the_same_value_as_APP_API_KEY
```

Nếu không đặt `NEXT_PUBLIC_API_URL`, frontend fallback về `http://localhost:8000`, trong khi backend mặc định chạy ở `7860`. Hãy đặt biến này khi chạy local và cấu hình URL Railway trên Vercel.

`NEXT_PUBLIC_API_KEY` được gửi tới trình duyệt nên người dùng có thể xem được; không đặt secret quản trị hoặc khóa Supabase tại biến `NEXT_PUBLIC_*`. Khóa này không thay thế xác thực người dùng.

## Chuẩn bị Supabase

Áp dụng các SQL script trong `database/` để tạo/cấu hình bảng, RPC và chính sách cho SOP/RAG, đơn hàng, analytics và feedback:

- `supabase_rag_v2.sql`
- `supabase_orders.sql`
- `supabase_analytics.sql`
- `supabase_feedback_human_in_loop.sql`

Backend cần quyền truy cập Supabase và các dòng SOP trong bảng vector. Script `scripts/ingest_sop_to_supabase.py` tính lại embedding cho SOP **đã có** trong bảng `sop_vectors`; script không nạp nội dung từ tệp local.

```powershell
python scripts/ingest_sop_to_supabase.py
```

## Chạy local

Cần Python 3.12, Node.js 22 và npm. Trước tiên cấu hình `.env` và Supabase như trên.

### Backend

Tại thư mục gốc:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 7860
```

Trên macOS/Linux, kích hoạt môi trường bằng `source .venv/bin/activate`.

### Frontend

Trong terminal khác:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000). Đảm bảo `NEXT_PUBLIC_API_KEY` khớp với `APP_API_KEY` và `NEXT_PUBLIC_API_URL` trỏ đến backend.

### Docker Compose

Sau khi tạo `.env` và cấu hình các dịch vụ cần thiết, chạy từ thư mục gốc:

```powershell
docker compose up --build
```

Mặc định frontend phục vụ cổng `3000`, backend cổng `7860`.

## Triển khai

- **Vercel:** đặt Root Directory là `frontend`; cấu hình `NEXT_PUBLIC_API_URL` trỏ đến backend Railway và `NEXT_PUBLIC_API_KEY` khớp `APP_API_KEY`.
- **Railway:** đặt Root Directory là `backend` để sử dụng `backend/Dockerfile`; cấu hình các biến môi trường backend và `FRONTEND_URL` thành domain Vercel. Railway cung cấp `PORT` khi chạy production.
- Nhánh hiện tại không có `vercel.json`, `railway.json` hoặc `Procfile`; cấu hình root directory trên nền tảng và Dockerfile được dùng để triển khai.

## Kiểm tra

GitHub Actions kiểm tra cú pháp Python, chạy ESLint và production build frontend. Có thể chạy frontend checks local:

```powershell
Set-Location frontend
npm run lint
npm run build
```
