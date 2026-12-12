# Agentic RAG hỗ trợ Chăm sóc Khách hàng

Hệ thống hỗ trợ nhân viên chăm sóc khách hàng (CSKH) phân tích phản hồi, tra cứu đơn hàng và SOP, sau đó đề xuất hướng xử lý cùng bản nháp trả lời. Nhân viên cần kiểm tra nội dung do hệ thống tạo trước khi gửi cho khách hàng.

## 1. Demo trực tuyến

- **Giao diện Web:** [Agentic RAG CSKH](https://agentic-rag-customer-support-rho.vercel.app) — Frontend trên Vercel.
- **Tài liệu và kiểm thử API:** [Swagger UI](https://agentic-rag-customer-support-production.up.railway.app/docs) — Backend trên Railway.

## 2. Kiến trúc và công nghệ

```mermaid
flowchart LR
    U[Nhân viên CSKH] --> FE[Next.js trên Vercel]
    FE -->|X-API-Key| API[FastAPI trên Railway]
    API --> IC[Phân loại ý định]
    IC --> OL[Tra cứu đơn hàng]
    IC --> HS[Tìm kiếm SOP kết hợp]
    HS -->|Gemini Embedding| DB[(Supabase PostgreSQL + pgvector)]
    OL --> DG[Sinh đề xuất và bản nháp]
    HS --> DG
    DG --> SR[Kiểm duyệt an toàn]
    SR --> API
    API --> FE
    DG -->|LLM inference| GROQ[Groq API]
```

Sau phân loại ý định, tra cứu đơn hàng và tìm kiếm SOP được thực hiện song song. Các bước tiếp theo tạo đề xuất/bản nháp và tự kiểm duyệt trước khi trả kết quả.

| Thành phần | Công nghệ / vai trò |
|---|---|
| Frontend | Next.js, React, TypeScript; triển khai trên Vercel |
| Backend | FastAPI, Python; triển khai trên Railway |
| Embedding | Google Gemini Embedding `gemini-embedding-001`, vector 768 chiều |
| LLM inference | Groq API; các model ứng viên: `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` |
| Cơ sở dữ liệu và tìm kiếm | Supabase PostgreSQL + pgvector; RPC `match_sop_hybrid` kết hợp tìm kiếm ngữ nghĩa và từ khóa bằng Reciprocal Rank Fusion (RRF) |

### Luồng Agentic RAG

1. `intent_classification` — phân loại ý định và nội dung phản hồi.
2. `order_lookup` — tra cứu trạng thái đơn hàng khi cần.
3. `hybrid_search` — tìm SOP liên quan bằng vector và từ khóa.
4. `draft_generation` — sinh đề xuất xử lý và bản nháp phản hồi.
5. `self_reflection` — kiểm tra an toàn, rà soát bản nháp.

## 3. Tính năng

- Phân loại phản hồi, nhận diện nhóm sự cố và mức độ ưu tiên.
- Tra cứu đơn hàng theo yêu cầu và dữ liệu SOP có liên quan.
- Đề xuất các bước xử lý cùng bản nháp phản hồi để nhân viên rà soát.
- Hybrid cache giúp tái sử dụng kết quả phân tích.
- Dashboard hiển thị nhóm sự cố, mức độ khẩn cấp, hướng xử lý, SOP và thống kê.
- Cho phép chỉnh sửa, sao chép bản nháp và gửi đánh giá phản hồi.
- Hỗ trợ giao diện sáng, tối và theo thiết lập hệ thống; có dữ liệu mẫu để chạy thử.

## 4. Cấu trúc dự án

```text
DoAnMonChinhThuc/
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── agents/          # Phân loại ý định, tra cứu và tư vấn
│       ├── api/             # Các endpoint FastAPI
│       ├── core/            # Cấu hình, bảo mật và logging
│       ├── rag/             # Truy xuất SOP
│       └── services/        # LLM, Supabase, cache và audit
├── data/
│   ├── knowledge/           # Tài liệu SOP
│   └── processed/           # Dữ liệu đánh giá mẫu
├── database/                # SQL schema và migration Supabase
├── evaluation/              # Bộ dữ liệu và công cụ đánh giá
├── frontend/
│   ├── app/                 # Giao diện Next.js
│   ├── Dockerfile
│   └── package.json
├── scripts/
│   └── ingest_sop_to_supabase.py
├── docker-compose.yml
└── README.md
```

## 5. Cấu hình biến môi trường

Backend đọc `.env` tại thư mục gốc. Frontend cần `NEXT_PUBLIC_API_URL` và `NEXT_PUBLIC_API_KEY` khi chạy/deploy; khi chạy Next.js cục bộ, có thể đặt hai biến này trong `frontend/.env.local`.

| Biến | Mô tả |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio API key, dùng cho `gemini-embedding-001` |
| `EMBEDDING_DIMENSIONS` | Số chiều embedding; đặt `768` |
| `GROQ_API_KEY` | API key dùng cho suy luận LLM |
| `GROQ_MODEL_NAME` | Model mặc định tham khảo: `openai/gpt-oss-20b`. Backend hiện thử danh sách model ứng viên cố định theo thứ tự trong bảng Tech Stack; biến này không thay đổi thứ tự đó. |
| `SUPABASE_URL` | URL của dự án Supabase |
| `SUPABASE_KEY` | Secret / Service Role Key của Supabase |
| `APP_API_KEY` | Khóa backend xác thực qua header `X-API-Key` |
| `NEXT_PUBLIC_API_URL` | URL backend Railway, ví dụ `https://agentic-rag-customer-support-production.up.railway.app` |
| `NEXT_PUBLIC_API_KEY` | Khóa gửi từ frontend; phải khớp `APP_API_KEY` |

Mẫu `.env` tại thư mục gốc:

```env
GEMINI_API_KEY=your_google_ai_studio_api_key
EMBEDDING_DIMENSIONS=768
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL_NAME=openai/gpt-oss-20b
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your_supabase_service_role_key
APP_API_KEY=replace_with_a_long_random_key
```

Frontend production cần hai biến sau trong cấu hình deploy của Vercel. Khi chạy cục bộ, đặt chúng trong `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_API_KEY=replace_with_the_same_key_as_APP_API_KEY
```

Không commit khóa thật vào repository. `NEXT_PUBLIC_API_KEY` được gửi từ trình duyệt nên có thể xem được ở phía client; đây là lớp bảo vệ API cơ bản, không thay thế xác thực/phân quyền người dùng.

## 6. Đồng bộ SOP và chạy thử

### Đồng bộ embedding SOP

Đảm bảo đã cấu hình `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_KEY` trong `.env`, áp dụng schema phù hợp (bao gồm `database/supabase_rag_v2.sql`) và đã có các dòng SOP trong bảng `sop_vectors`. Script dưới đây tạo lại embedding Gemini cho các SOP hiện có và cập nhật vector trên Supabase:

```bash
python scripts/ingest_sop_to_supabase.py
```

### Chạy ứng dụng cục bộ

Yêu cầu Python 3.12, Node.js LTS và npm. Khởi chạy backend và frontend ở hai terminal:

```bash
# Terminal 1 — tại thư mục gốc
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

```bash
# Terminal 2
cd frontend
npm install
npm run dev
```

Trước khi khởi chạy frontend, tạo `frontend/.env.local` theo mẫu phía trên và đặt `NEXT_PUBLIC_API_KEY` trùng `APP_API_KEY` trong `.env` gốc. Mở `http://localhost:3000`.

Trên Windows PowerShell, có thể kích hoạt môi trường ảo bằng `.\.venv\Scripts\Activate.ps1`; nếu không, dùng `.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt` để cài dependencies.

### Gọi API phân tích

Endpoint `POST /api/v1/analyze` yêu cầu header `X-API-Key` có giá trị khớp với `APP_API_KEY`:

```bash
curl -X POST "https://agentic-rag-customer-support-production.up.railway.app/api/v1/analyze" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your_app_api_key" \
  -d '{"raw_review":"Đơn hàng đã quá ngày giao dự kiến nhưng chưa có cập nhật."}'
```

Ví dụ request JSON:

```json
{
  "raw_review": "Đơn hàng đã quá ngày giao dự kiến nhưng chưa có cập nhật."
}
```

Backend cũng cung cấp Swagger UI tại `/docs`. Không gửi khóa thật trong ví dụ, issue hoặc log công khai.
