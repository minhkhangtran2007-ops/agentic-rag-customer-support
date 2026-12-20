from pathlib import Path
import matplotlib.pyplot as plt
import numpy as np

# Tông màu khớp với slide
COLOR_BEFORE = '#8fa6ab'
COLOR_AFTER = '#3b737d'
BG_COLOR = '#f4f7f7'
plt.rcParams['font.sans-serif'] = ['DejaVu Sans', 'Arial']

fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13, 5.2), dpi=200)
fig.patch.set_facecolor(BG_COLOR)

# --- Biểu đồ 1: Độ chính xác phân loại, truy xuất & gọi Tool (%) ---
labels1 = [
    'Recall@3\n(Tìm đúng SOP)',
    'MRR\n(Xếp hạng SOP)',
    'Tool Call\nAccuracy',
    'Category\nAccuracy*'
]
before1 = [69.0, 60.3, 90.0, 0.0]
after1 = [89.7, 82.8, 90.0, 84.2]

x1 = np.arange(len(labels1))
w = 0.35

ax1.set_facecolor(BG_COLOR)
b1 = ax1.bar(x1 - w/2, before1, w, label='Trước (Baseline 22/11)', color=COLOR_BEFORE)
b2 = ax1.bar(x1 + w/2, after1, w, label='Sau (Cải tiến 20/12)', color=COLOR_AFTER)

ax1.set_ylabel('Tỷ lệ (%)', fontsize=10)
ax1.set_title(
    'Độ chính xác phân loại, truy xuất & gọi Tool (%)',
    fontsize=11.5, fontweight='bold', pad=12, color='#0f2c33'
)
ax1.set_xticks(x1)
ax1.set_xticklabels(labels1, fontsize=9.5, color='#1a2e35')
ax1.set_ylim(0, 112)
ax1.grid(axis='y', linestyle='--', alpha=0.5)
ax1.spines['top'].set_visible(False)
ax1.spines['right'].set_visible(False)
ax1.legend(loc='upper right', fontsize=8.5)

for bar in b1:
    h = bar.get_height()
    txt = 'N/A*' if h == 0 else f'{h:.1f}%'
    ax1.text(
        bar.get_x() + bar.get_width()/2, h + 1.5, txt,
        ha='center', va='bottom', fontsize=8.5, color='#2c3e50'
    )
for bar in b2:
    h = bar.get_height()
    ax1.text(
        bar.get_x() + bar.get_width()/2, h + 1.5, f'{h:.1f}%',
        ha='center', va='bottom', fontsize=8.5, fontweight='bold', color='#0f2c33'
    )

# --- Biểu đồ 2: Điểm chất lượng LLM-as-a-Judge (Thang 1–5) ---
labels2 = ['Faithfulness\n(Trung thực SOP)', 'Relevance\n(Đúng trọng tâm)']
before2 = [4.40, 4.17]
after2 = [4.60, 4.60]

x2 = np.arange(len(labels2))
ax2.set_facecolor(BG_COLOR)
b3 = ax2.bar(x2 - w/2, before2, w, label='Trước (Baseline 22/11)', color=COLOR_BEFORE)
b4 = ax2.bar(x2 + w/2, after2, w, label='Sau (Cải tiến 20/12)', color=COLOR_AFTER)

ax2.set_ylabel('Điểm trung bình', fontsize=10)
ax2.set_title(
    'Điểm chất lượng LLM-as-a-Judge (Thang 1–5)',
    fontsize=11.5, fontweight='bold', pad=12, color='#0f2c33'
)
ax2.set_xticks(x2)
ax2.set_xticklabels(labels2, fontsize=9.5, color='#1a2e35')
ax2.set_ylim(0, 5.7)
ax2.grid(axis='y', linestyle='--', alpha=0.5)
ax2.spines['top'].set_visible(False)
ax2.spines['right'].set_visible(False)
ax2.legend(loc='lower right', fontsize=8.5)

for bar in b3:
    h = bar.get_height()
    ax2.text(
        bar.get_x() + bar.get_width()/2, h + 0.08, f'{h:.2f}',
        ha='center', va='bottom', fontsize=9, color='#2c3e50'
    )
for bar in b4:
    h = bar.get_height()
    ax2.text(
        bar.get_x() + bar.get_width()/2, h + 0.08, f'{h:.2f}',
        ha='center', va='bottom', fontsize=9, fontweight='bold', color='#0f2c33'
    )

plt.tight_layout(pad=2.2)

# Luôn lưu vào đúng thư mục chứa file plot_benchmark.py (evaluation/)
out_path = Path(__file__).resolve().parent / 'benchmark_20_12.png'
plt.savefig(out_path, facecolor=fig.get_facecolor(), bbox_inches='tight')
print(f'Đã lưu biểu đồ tại: {out_path}')