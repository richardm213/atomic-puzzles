export type MatchRecording = {
  videoId: string;
  label: string;
  startSeconds?: number;
};

const recording = (videoId: string, label: string, startSeconds?: number): MatchRecording => ({
  videoId,
  label,
  ...(startSeconds === undefined ? {} : { startSeconds }),
});

// Match IDs come from the tournament archive, with fixture IDs for games which
// have a recording but have not been linked to an archived match.
const recordings: Record<string, readonly MatchRecording[]> = {
  // AWC 2017–2022
  CiKRgpCD: [recording("Yc8XY7UaJZw", "Tipau — AWC 2017 final", 944)],
  "16KQLuNf": [recording("C7QfpDjw_D0", "Natso — Tipau vs Arka50, AWC 2018")],
  Yr9V8s5R: [recording("eziT5MgZBaw", "ProgramFOX — onubense vs Tipau, AWC 2018")],
  bznxwmtV: [recording("e2MWCTX102g", "Natso & ijh — AWC 2019 final")],
  "https://lichess.org/8iayVngM": [recording("u_AlQzzFCfs", "Wolfram_EP — GrandLapin vs Xeransis")],
  EyCubNHP: [recording("KQzW0nDHMac", "Tipau — AWC 2020 grand final")],
  P1Ui5BRe: [recording("A9YcvkleIcA", "Wolfram_EP — semifinal vs Arka50")],
  "4DXKWeZj": [recording("cx9VSbRBsBA", "Wolfram_EP — quarterfinal vs vlad_00", 1310)],
  uiSBDFzL: [recording("cx9VSbRBsBA", "Wolfram_EP — Natso vs fast-tsunami")],
  jopcO33u: [recording("cRIKb2u76PQ", "Wolfram_EP — GrandLapin vs catask and Natso vs Hysterix")],
  "65z1kB4N": [recording("cRIKb2u76PQ", "Wolfram_EP — GrandLapin vs catask and Natso vs Hysterix")],
  WoXPwYEx: [recording("6ho5V-_KB-A", "Wolfram_EP — pashpash vs lesha2002")],
  "5RiWNeKk": [recording("25GreOWlFLU", "Wolfram_EP — Hysterix vs Astavakra")],
  lnuxDuIO: [recording("fp0Qo9eCjYs", "Wolfram_EP — Natso vs Dartanian")],
  "https://lichess.org/eMpuNKw7": [
    recording("PSCPOklfxng", "Wolfram_EP — vs LasseActon123protea", 209),
  ],
  mSKqLQMD: [recording("cmDN3AAJR_U", "Natso & ijh — AWC 2021 final")],
  YVhz4rHI: [recording("B8N7EIBmsyU", "Wolfram_EP — vs pashpash")],
  J432CVDj: [recording("qtK6oZiK2yY", "Wolfram_EP — vlad_00 vs Astavakra")],
  WsfEDjdz: [recording("E6UpRlrvnR4", "Wolfram_EP — vlad_00 vs chrisrapid")],
  "5xtZlERw": [recording("7i8gSH2UyD4", "Wolfram_EP — vs Astavakra")],
  "8mvuTZDT": [recording("Wny4aY-kTx4", "Wolfram_EP — vs Natso")],
  zb6MED5m: [recording("VsgBWc5I9yI", "Wolfram_EP — vs Stephanie_s_Symphony")],
  "awc2021:awc2021-lb-r2-m3": [recording("eGvVmYOW8KY", "Wolfram_EP — vs zamendola")],
  "awc2021:awc2021-lb-r4-m2": [recording("NYhFFRlFQlk", "Wolfram_EP — vs lesha2002")],
  BF2D7jA4: [recording("prNTcRRK2hk", "Natso, ijh & iubar — AWC 2022 final")],
  // AWC 2024–2026
  Nafz4Xwm: [
    recording("bEL2MzULmRg", "JSF — AWC 2024 grand final, part 1"),
    recording("bbJMwhKzXvY", "JSF — part 2"),
    recording("AP7Ate-CQmc", "JSF — finale"),
  ],
  nDW7E1oN: [recording("QQqMEtlVqro", "JSF — AWC 2025 grand final, part 1")],
  dyuRqZXl: [recording("hcRAPXsblUQ", "JSF — AWC 2025 grand final reset")],
  cpThVuEn: [recording("fwG1prQnKiU", "JSF — winners final vs Maxwell")],
  luxvvjI8: [
    recording("b2yOZwdwaHg", "JSF — semifinal vs Natso"),
    recording("ucDoQeLLO9Q", "Puredication — semifinal recap"),
  ],
  Yz2hEL8O: [recording("9UhW94vMnlE", "JSF — quarterfinal vs sutcunuri")],
  "8WZ0vcGV": [recording("QAhreInnkXU", "JSF — round of 16 vs DanDan2016")],
  PCTuPDio: [recording("0G5yV52_sjQ", "Puredication — Natso vs sutcunuri")],
  "awc2026:lb-final": [recording("JX0_EuqrwKE", "Puredication — Maxwell vs Natso, losers final")],
  h8V7aN95: [recording("hqzQAsXNLaI", "Puredication — Natso vs ReChesster")],
  "2lkc6iAM": [recording("CMe1bqZuFkQ", "Puredication — sutcunuri vs RabbieR recap")],
  KcWXUDDW: [recording("LSHoFfJaAwo", "Puredication — ReChesster vs Quasabianth recap")],
  L1Crs7XT: [recording("Pbc8y_6UVQs", "Puredication — Quasabianth vs DanDan2016")],
  VbDQrCNS: [recording("fboesAlBSF0", "Puredication — ReChesster vs Maracker")],
  obX8148G: [recording("nnCf9n2rm44", "Puredication — RabbieR vs RenaudMerle")],
  eX7RFGU0: [recording("JP-Vs7-YtPY", "Puredication — sutcunuri vs sircachetes")],
  wWhCI7Xt: [recording("P0dZDgDvnP8", "Puredication — Maxwell vs JudeBaeTorrens")],
  // Other archived tournaments
  zZBtysvM: [recording("zFpH_xQq3dw", "Wolfram_EP — Atomic960 World Championship 2023 final")],
  "6tzNHGmx": [recording("K3FY1fJo7TY", "JSF — Hyper Atomic Championship quarterfinal")],
  "2J608jsi": [recording("GQfMGQSYPzg", "JSF — Hyper Atomic Championship round of 16")],
  O8Pbc0o1: [recording("uMupAYC4UFM", "JSF — Atomic Openings Championship final")],
  BqZf8OS8: [recording("wBcxOTFTqRc", "JSF — Atomic Openings Championship semifinal")],
};

export const matchRecordings = (matchId: string, tournament?: string, fixtureId?: string) =>
  recordings[matchId] ?? recordings[`${tournament}:${fixtureId}`] ?? [];

export const recordingUrl = ({ videoId, startSeconds }: MatchRecording) =>
  `https://www.youtube.com/watch?v=${videoId}${startSeconds ? `&t=${startSeconds}` : ""}`;
