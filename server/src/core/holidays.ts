/**
 * Libur nasional dan cuti bersama (FR-LOC-02, UC-27).
 * Sumber 2027: SKB 3 Menteri tanggal 15 September 2026 (setneg.go.id, "Inilah SKB 3 Menteri Libur Nasional
 * dan Cuti Bersama 2027"): 18 hari libur nasional dan 8 cuti bersama. 2026 hanya sisa Desember.
 * Tahun yang belum ada di sini TIDAK dianggap bebas libur: lihat holidaysKnown().
 */
export interface Holiday { date: string; name: string; kind: "nasional" | "cuti_bersama" }

const n = (date: string, name: string): Holiday => ({ date, name, kind: "nasional" });
const c = (date: string, name: string): Holiday => ({ date, name, kind: "cuti_bersama" });

export const HOLIDAYS: readonly Holiday[] = [
  c("2026-12-24", "Cuti bersama Natal"), n("2026-12-25", "Hari Raya Natal"),
  n("2027-01-01", "Tahun Baru Masehi"), n("2027-01-05", "Isra Mikraj"),
  c("2027-02-05", "Cuti bersama Imlek"), n("2027-02-06", "Tahun Baru Imlek"),
  n("2027-03-08", "Hari Suci Nyepi"), c("2027-03-09", "Cuti bersama Idulfitri"),
  n("2027-03-10", "Idulfitri"), n("2027-03-11", "Idulfitri"),
  c("2027-03-12", "Cuti bersama Idulfitri"), c("2027-03-15", "Cuti bersama Idulfitri"),
  c("2027-03-25", "Cuti bersama Wafat Yesus Kristus"), n("2027-03-26", "Wafat Yesus Kristus"),
  n("2027-03-28", "Paskah"), n("2027-05-01", "Hari Buruh"), n("2027-05-06", "Kenaikan Yesus Kristus"),
  n("2027-05-17", "Iduladha"), c("2027-05-18", "Cuti bersama Iduladha"),
  c("2027-05-19", "Cuti bersama Waisak"), n("2027-05-20", "Hari Raya Waisak"),
  n("2027-06-01", "Hari Lahir Pancasila"), n("2027-06-06", "Tahun Baru Islam"),
  n("2027-08-15", "Maulid Nabi Muhammad"), n("2027-08-17", "Proklamasi Kemerdekaan"),
  c("2027-12-24", "Cuti bersama Natal"), n("2027-12-25", "Hari Raya Natal"), n("2027-12-26", "Isra Mikraj"),
];

const byDate = new Map(HOLIDAYS.map((h) => [h.date, h]));
export const holidayOn = (date: string): Holiday | undefined => byDate.get(date);
export const holidaysKnown = (date: string) => date >= "2026-12-01" && date <= "2027-12-31";
