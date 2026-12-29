import { Trash2, X } from 'lucide-react';
import { getFinish, type RollRecord } from '../types/dice';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  records: RollRecord[];
  onClear: () => void;
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function HistoryDrawer({ open, onClose, records, onClear }: HistoryDrawerProps) {
  if (!open) return null;

  const totalRolls = records.length;
  const average = totalRolls > 0
    ? (records.reduce((acc, r) => acc + r.total, 0) / totalRolls).toFixed(1)
    : '—';
  const highest = totalRolls > 0 ? Math.max(...records.map((r) => r.total)) : '—';
  const lowest = totalRolls > 0 ? Math.min(...records.map((r) => r.total)) : '—';

  return (
    <aside
      aria-label="Riwayat Lemparan"
      className="fixed top-4 right-4 bottom-4 z-30 w-[min(340px,calc(100vw-2rem))] flex flex-col rounded-xl border border-white/10 bg-[#16191D]/95 shadow-2xl text-[#F4F1EA]"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/8">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-[#F4F1EA]">
            Riwayat Lemparan
          </h2>
          <p className="text-xs text-[#A39E93] mt-0.5 tabular-nums">
            {totalRolls} lemparan tersimpan
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup riwayat"
          className="h-9 w-9 flex items-center justify-center rounded-lg text-[#B8B2A6] hover:text-[#F4F1EA] hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Ringkasan Statistik */}
      <div className="grid grid-cols-3 gap-2 px-5 py-3.5 border-b border-white/8">
        <div>
          <div className="text-[11px] text-[#A39E93]">Rata-rata</div>
          <div className="font-mono text-base font-semibold tabular-nums text-[#F4F1EA] mt-0.5">
            {average}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#A39E93]">Tertinggi</div>
          <div className="font-mono text-base font-semibold tabular-nums text-[#C89D4C] mt-0.5">
            {highest}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#A39E93]">Terendah</div>
          <div className="font-mono text-base font-semibold tabular-nums text-[#F4F1EA] mt-0.5">
            {lowest}
          </div>
        </div>
      </div>

      {/* Daftar Riwayat */}
      <div className="flex-1 overflow-y-auto tray-scroll px-5 py-2">
        {records.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
            <p className="text-sm text-[#B8B2A6]">Belum ada lemparan tercatat.</p>
            <p className="text-xs text-[#858077] mt-1">
              Tekan Spasi atau tombol Lempar untuk mulai.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/6">
            {records.map((rec) => {
              const finish = getFinish(rec.finish);
              return (
                <li
                  key={rec.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-[#B8B2A6]">
                      <span className="font-medium text-[#F4F1EA] tabular-nums">
                        {rec.count}D{rec.sides}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{finish.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#8E897F]">
                        {formatTime(rec.timestamp)}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-[#A39E93] tabular-nums mt-1 truncate">
                      {rec.values.join(' · ')}
                    </div>
                  </div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[#F4F1EA] shrink-0">
                    {rec.total}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {records.length > 0 && (
        <div className="px-5 py-3.5 border-t border-white/8">
          <button
            type="button"
            onClick={onClear}
            className="w-full h-9 px-3 rounded-lg border border-white/10 text-xs font-medium text-[#D6D0C4] hover:text-[#F4F1EA] hover:bg-white/6 transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Riwayat</span>
          </button>
        </div>
      )}
    </aside>
  );
}
