/**
 * Profil demo sintetis untuk empat segmen (FR-DEMO-03). SEMUA data fiktif (BR-06):
 * nama, alamat (domain .example), dan pesan dibuat untuk demo dan tidak berasal dari orang nyata.
 */
export type DemoProfileId = "karyawan" | "founder" | "mahasiswa" | "freelancer";

export interface DemoExpected {
  title: string; direction: "saya" | "mereka"; counterpart?: string; dueOffsetHours?: number; estimateMinutes?: number; confidence: number; context?: string;
}
export interface DemoMessage {
  id: string; channel: "gmail" | "chat"; senderName: string; senderAddress: string; subject?: string;
  snippet: string; maskedText: string; expected: DemoExpected[];
}
export interface DemoEvent {
  id: string; title: string; startOffsetMinutes: number; isHost: boolean;
  hasDescription: boolean; hasDocs: boolean; attendeeCount: number; hasPrepTask: boolean;
}
export interface DemoProfile { label: string; description: string; messages: DemoMessage[]; events: DemoEvent[] }

export const DEMO_PROFILES: Record<DemoProfileId, DemoProfile> = {
  mahasiswa: {
    label: "Mahasiswa",
    description: "Tugas kuliah dan organisasi; pesan dari dosen dan teman di chat.",
    messages: [
      { id: "dm-mhs-1", channel: "chat", senderName: "Bu Rina (dosen, fiktif)", senderAddress: "rina@kampus.example", subject: "Laporan praktikum", snippet: "Laporan praktikum 4 dikumpul paling lambat Minggu jam 17.00 ya",
        maskedText: "Bu Rina: Laporan praktikum 4 dikumpul paling lambat Minggu jam 17.00 ya, kirim ke [EMAIL_1]",
        expected: [{ title: "Kumpulkan laporan praktikum 4", direction: "saya", counterpart: "Bu Rina", dueOffsetHours: 30, estimateMinutes: 120, confidence: 0.92, context: "kuliah" }] },
      { id: "dm-mhs-2", channel: "chat", senderName: "Dimas (teman, fiktif)", senderAddress: "dimas@mail.example", snippet: "Besok aku kirim bagian slide kamu ya, jam 8 pagi",
        maskedText: "Dimas: Besok aku kirim bagian slide kamu ya, jam 8 pagi",
        expected: [{ title: "Dimas mengirim bagian slide", direction: "mereka", counterpart: "Dimas", dueOffsetHours: 20, confidence: 0.85, context: "organisasi" }] },
    ],
    events: [
      { id: "dev-mhs-1", title: "Kuliah Basis Data", startOffsetMinutes: 150, isHost: false, hasDescription: true, hasDocs: false, attendeeCount: 40, hasPrepTask: false },
      { id: "dev-mhs-2", title: "Rapat himpunan", startOffsetMinutes: 400, isHost: true, hasDescription: false, hasDocs: false, attendeeCount: 8, hasPrepTask: false },
    ],
  },
  karyawan: {
    label: "Karyawan",
    description: "Pekerjaan utama dan usaha sampingan dengan saldo waktu terpisah.",
    messages: [
      { id: "dm-kry-1", channel: "gmail", senderName: "Pak Heru (atasan, fiktif)", senderAddress: "heru@kantor.example", subject: "Laporan kuartal", snippet: "Tolong laporan kuartal 4 sudah di meja saya Jumat pagi",
        maskedText: "Pak Heru: Tolong laporan kuartal 4 sudah di meja saya Jumat pagi, ya.",
        expected: [{ title: "Selesaikan laporan kuartal 4", direction: "saya", counterpart: "Pak Heru", dueOffsetHours: 48, estimateMinutes: 240, confidence: 0.9, context: "pekerjaan utama" }] },
      { id: "dm-kry-2", channel: "chat", senderName: "Sari (pelanggan usaha sampingan, fiktif)", senderAddress: "sari@mail.example", snippet: "Bisa antar pesanan 20 kue hari Sabtu?",
        maskedText: "Sari: Bisa antar pesanan 20 kue hari Sabtu?",
        expected: [{ title: "Antar pesanan 20 kue untuk Sari", direction: "saya", counterpart: "Sari", dueOffsetHours: 72, estimateMinutes: 90, confidence: 0.7, context: "usaha sampingan" }] },
    ],
    events: [
      { id: "dev-kry-1", title: "Sinkronisasi tim", startOffsetMinutes: 130, isHost: false, hasDescription: true, hasDocs: true, attendeeCount: 6, hasPrepTask: false },
      { id: "dev-kry-2", title: "Presentasi ke klien", startOffsetMinutes: 600, isHost: true, hasDescription: true, hasDocs: false, attendeeCount: 5, hasPrepTask: false },
    ],
  },
  founder: {
    label: "Founder startup",
    description: "Banyak peran; janji ke investor, tim, dan pelanggan; janji pihak lain menentukan.",
    messages: [
      { id: "dm-fdr-1", channel: "gmail", senderName: "Ibu Maya (calon investor, fiktif)", senderAddress: "maya@dana.example", subject: "Tindak lanjut pertemuan", snippet: "Mohon kirim proyeksi keuangan sebelum Rabu, nanti kami jadwalkan diskusi lanjutan",
        maskedText: "Ibu Maya: Mohon kirim proyeksi keuangan sebelum Rabu, nanti kami jadwalkan diskusi lanjutan.",
        expected: [{ title: "Kirim proyeksi keuangan ke Ibu Maya", direction: "saya", counterpart: "Ibu Maya", dueOffsetHours: 60, estimateMinutes: 180, confidence: 0.9, context: "penggalangan dana" }] },
      { id: "dm-fdr-2", channel: "gmail", senderName: "Rudi (vendor, fiktif)", senderAddress: "rudi@vendor.example", subject: "Penawaran", snippet: "Penawaran revisi akan kami kirim Kamis siang",
        maskedText: "Rudi: Penawaran revisi akan kami kirim Kamis siang.",
        expected: [{ title: "Rudi mengirim penawaran revisi", direction: "mereka", counterpart: "Rudi", dueOffsetHours: 72, confidence: 0.88, context: "operasional" }] },
    ],
    events: [
      { id: "dev-fdr-1", title: "Rapat dewan penasihat", startOffsetMinutes: 240, isHost: true, hasDescription: false, hasDocs: false, attendeeCount: 5, hasPrepTask: false },
      { id: "dev-fdr-2", title: "Demo ke calon pelanggan", startOffsetMinutes: 900, isHost: true, hasDescription: true, hasDocs: true, attendeeCount: 3, hasPrepTask: true },
    ],
  },
  freelancer: {
    label: "Freelancer banyak klien",
    description: "Permintaan revisi dan tenggat bertabrakan; tindak lanjut klien dan pembayaran.",
    messages: [
      { id: "dm-frl-1", channel: "gmail", senderName: "Budi (klien A, fiktif)", senderAddress: "budi@klien-a.example", subject: "Revisi desain", snippet: "Bisa revisi logo dan kirim besok pagi?",
        maskedText: "Budi: Bisa revisi logo dan kirim besok pagi?",
        expected: [{ title: "Revisi logo untuk Budi", direction: "saya", counterpart: "Budi", dueOffsetHours: 18, estimateMinutes: 150, confidence: 0.8, context: "klien A" }] },
      { id: "dm-frl-2", channel: "chat", senderName: "Wati (klien B, fiktif)", senderAddress: "wati@klien-b.example", snippet: "Pembayaran termin kedua kami transfer Jumat",
        maskedText: "Wati: Pembayaran termin kedua kami transfer Jumat.",
        expected: [{ title: "Wati mentransfer pembayaran termin kedua", direction: "mereka", counterpart: "Wati", dueOffsetHours: 90, confidence: 0.86, context: "klien B" }] },
    ],
    events: [
      { id: "dev-frl-1", title: "Kick-off proyek klien C", startOffsetMinutes: 200, isHost: false, hasDescription: true, hasDocs: true, attendeeCount: 4, hasPrepTask: false },
      { id: "dev-frl-2", title: "Presentasi konsep ke klien A", startOffsetMinutes: 1500, isHost: true, hasDescription: false, hasDocs: false, attendeeCount: 3, hasPrepTask: false },
    ],
  },
};

export const DEMO_BANNER = "DEMO: data sintetis, bukan data nyata";
