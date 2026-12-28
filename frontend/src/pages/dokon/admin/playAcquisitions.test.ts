import { describe, expect, it } from "vitest";
import { parsePlayAcquisitions } from "./playAcquisitions";

const header = "Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors,Store listing conversion rate";
const sample = "2024-02-29,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,3,100,0.03";

const utf8 = (text: string) => new TextEncoder().encode(text).buffer;
function utf16le(text: string) {
  const bytes = new ArrayBuffer(text.length * 2);
  const view = new DataView(bytes);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
  return bytes;
}

const parse = (csv: string) => parsePlayAcquisitions(utf8(csv), "2024-02-28", "2024-03-01");
const report = (...rows: string[]) => [header, ...rows].join("\r\n");

describe("Play Store traffic source report", () => {
  it("aggregates matching breakdowns, keeps reported zeros and skips absent days", () => {
    const csv = report(
      "2024-03-02,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,20,100,0.20",
      "2024-03-01,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,0,5,0",
      "2024-02-28,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,6,100,0.06",
      "2024-02-28,andozaai.com,Other,,Other,andoza_landing,3,20,0.15",
      "2024-02-27,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,41,100,0.41",
      "2024-02-28,andozaai.com,Other,,,andoza_landing,1,100,0.01",
    );
    expect(parse(csv)).toEqual([
      { date: "2024-02-28", platform: "android", downloads: 10 },
      { date: "2024-03-01", platform: "android", downloads: 0 },
    ]);
  });

  it("requires exact app, campaign and accepted sources and ignores unrelated metrics", () => {
    const ignored = [
      sample.replace("andozaai.com", "another.app"),
      sample.replace("andoza_landing", "Other"),
      sample.replace("andoza_landing", "andoza_landing_extra"),
      sample.replace("andozaai.uz", "other.site"),
      sample.replace("andozaai.uz", "andozaai.uz.extra"),
      sample.replace("andozaai.uz", "Other").replace("andoza_landing", ""),
      sample.replace("andozaai.uz", "").replace("andoza_landing", "newsletter"),
      sample.replace("andoza_landing", "other").replace(",3,", ",,"),
    ];
    expect(parse(report(...ignored))).toEqual([]);
    expect(parse(header)).toEqual([]);
    expect(parse(report(...ignored, sample.replace("100,0.03", ",")))).toEqual([
      { date: "2024-02-29", platform: "android", downloads: 3 },
    ]);
  });

  it.each([
    ["UTF-8", utf8, ""], ["UTF-8 BOM", utf8, "\ufeff"],
    ["UTF-16LE", utf16le, ""], ["UTF-16LE BOM", utf16le, "\ufeff"],
  ] as const)("handles %s, quoted commas, escaped quotes, Unicode, and multiline fields", (_, encode, bom) => {
    const quotedHeader = header.split(",").map((name) => `"${name}"`).join(",");
    const csv = bom + quotedHeader + "\n" +
      '2024-02-29,andozaai.com,Other,"Xona, ""reja""\r\n🏡",Other,andoza_landing,"4",100,0.04\r\n' +
      '2024-02-29,andozaai.com,Other,"Бошқа",Other,andoza_landing,"2",100,0.02\n';
    expect(parsePlayAcquisitions(encode(csv), "2024-02-29", "2024-02-29")).toEqual([
      { date: "2024-02-29", platform: "android", downloads: 6 },
    ]);
  });

  it("rejects a repeated breakdown even with changed counts or quoting", () => {
    expect(() => parse(report(sample, sample))).toThrow();
    expect(() => parse(report(sample, sample.replace("andozaai.uz", '"andozaai.uz"').replace(",3,", ",4,")))).toThrow();
    expect(() => parse(report(sample, sample.replace("Third-party referrals", "Other")))).not.toThrow();
  });

  it.each(["", " ", "-1", "+3", "3.0", "1e3", "10%", "NaN", "9007199254740992"])(
    "rejects invalid acquisition count %j on a relevant row", (quantity) => {
      expect(() => parse(report(sample.replace(",3,", `,${quantity},`)))).toThrow();
    },
  );

  it("rejects unsafe daily sums", () => {
    const huge = sample.replace(",3,", ",9007199254740991,").replace("andozaai.uz", "Other");
    expect(() => parse(report(sample, huge))).toThrow();
  });

  it("checks calendar dates and the inclusive filter", () => {
    for (const date of ["", "2024-02-30", "2023-02-29", "2024-2-9", "2024-03-01Z"]) {
      expect(() => parse(report(sample.replace("2024-02-29", date)))).toThrow();
    }
    expect(() => parsePlayAcquisitions(utf8(header), "2024-02-30", "2024-03-01")).toThrow();
    expect(() => parsePlayAcquisitions(utf8(header), "2024-03-02", "2024-03-01")).toThrow();
  });

  it("rejects wrong or truncated schema, invalid encoding, and malformed quotes without leaking data", () => {
    const invalid = [
      "", "Date,Country,Installers", header.replace("Search term", "Country"),
      header.replace("Store listing acquisitions", "Store listing visitors"),
      report(sample.slice(0, -6)), report(sample + ",extra"),
      report(sample.replace("Third-party referrals", "")),
      report(sample.replace(",,", ',"private,legible,')),
      report(sample.replace(",,", ',private"term,')),
      report(sample.replace(",,", ',"private"term,')),
    ];
    for (const csv of invalid) {
      expect(() => parse(csv)).toThrow(/^Invalid Google Play traffic source report$/);
    }
    expect(() => parsePlayAcquisitions(new Uint8Array([0xff, 0xfe, 0x22]).buffer, "2024-02-28", "2024-03-01")).toThrow();
  });
});
