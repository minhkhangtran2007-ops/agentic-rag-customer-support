CREATE TABLE IF NOT EXISTS public.orders (
    order_id text PRIMARY KEY,
    customer_tier text NOT NULL CHECK (
        customer_tier IN ('Thường', 'VIP', 'Kim Cương')
    ),
    product_name text NOT NULL,
    order_value numeric NOT NULL CHECK (order_value >= 0),
    status text NOT NULL CHECK (
        status IN (
            'đang giao',
            'giao thành công',
            'giao thất bại',
            'đã hủy',
            'đang hoàn tiền'
        )
    ),
    shipping_region text NOT NULL CHECK (
        shipping_region IN ('nội thành', 'ngoại thành', 'vùng sâu vùng xa')
    ),
    created_at timestamptz NOT NULL DEFAULT now(),
    note text
);

INSERT INTO public.orders (
    order_id,
    customer_tier,
    product_name,
    order_value,
    status,
    shipping_region,
    created_at,
    note
)
VALUES
    (
        '991101', 'Thường', 'Máy lọc không khí mini', 1890000,
        'đang giao', 'vùng sâu vùng xa', '2026-11-11T08:30:00+07:00',
        'Giao chậm do mưa lớn và sạt lở tuyến đường; có thể áp dụng phụ phí vùng sâu 30.000 đồng nếu phát sinh và phải báo trước.'
    ),
    (
        '991102', 'VIP', 'Tai nghe không dây', 1250000,
        'giao thất bại', 'ngoại thành', '2026-11-12T10:15:00+07:00',
        'Đơn vị vận chuyển đã thử giao 2 lần trong 2 ngày; khách cần xác nhận còn nhu cầu để yêu cầu giao lại, phí chỉ thu theo báo giá hãng.'
    ),
    (
        '991103', 'Thường', 'Áo khoác chống nắng', 690000,
        'giao thành công', 'nội thành', '2026-10-24T13:20:00+07:00',
        'Khách đã nhận ngày 2026-10-26 và liên hệ đổi ý ngày 2026-11-12; đã quá thời hạn đổi trả 7 ngày lịch.'
    ),
    (
        '991104', 'Kim Cương', 'Laptop hiệu năng cao', 38990000,
        'đang hoàn tiền', 'nội thành', '2026-11-03T09:05:00+07:00',
        'Đã duyệt hoàn sau khi kho xác nhận hàng trả đạt kiểm định; hoàn về thẻ, thời gian ngân hàng dự kiến 5–10 ngày làm việc.'
    ),
    (
        '991105', 'VIP', 'Máy pha cà phê', 4590000,
        'giao thành công', 'nội thành', '2026-11-14T11:40:00+07:00',
        'Đơn được giao nhanh trong ngày; ưu đãi VIP giảm 20% phí giao nhanh tối đa 25.000 đồng nếu đủ điều kiện chương trình.'
    ),
    (
        '991106', 'Thường', 'Bộ ly thủy tinh 6 chiếc', 520000,
        'giao thành công', 'ngoại thành', '2026-11-15T15:10:00+07:00',
        'Khách báo một chiếc ly nứt sau khi nhận; cần tiếp nhận ảnh sản phẩm, bao bì và mã đơn trong 24 giờ để xác minh hư hỏng vận chuyển.'
    ),
    (
        '991107', 'Kim Cương', 'Điện thoại thông minh', 24990000,
        'đã hủy', 'nội thành', '2026-11-13T16:25:00+07:00',
        'Đơn bị hủy trước khi bàn giao cho đơn vị vận chuyển; khoản đã thanh toán được hoàn về phương thức ban đầu sau khi đối soát.'
    ),
    (
        '991108', 'Thường', 'Bàn phím cơ', 1790000,
        'đang giao', 'nội thành', '2026-11-16T08:00:00+07:00',
        'Đơn tiêu chuẩn, thời gian dự kiến nội thành 1–2 ngày làm việc kể từ lúc bàn giao cho đơn vị vận chuyển.'
    ),
    (
        '991109', 'VIP', 'Máy hút bụi cầm tay', 3290000,
        'giao thất bại', 'vùng sâu vùng xa', '2026-11-10T12:45:00+07:00',
        'Khách đổi địa chỉ sau khi hãng nhận kiện; đang chờ hãng xác nhận khả năng đổi tuyến và phụ phí trước khi cập nhật.'
    ),
    (
        '991110', 'Kim Cương', 'Đồng hồ thông minh', 7290000,
        'giao thành công', 'ngoại thành', '2026-11-09T14:35:00+07:00',
        'Khách yêu cầu bảo hành do rơi vỡ; hạng thành viên không miễn trừ điều kiện loại trừ, cần trung tâm kỹ thuật kiểm tra và báo giá nếu sửa tính phí.'
    )
ON CONFLICT (order_id) DO NOTHING;
