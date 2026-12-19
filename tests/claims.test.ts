import { describe, expect, it } from "vitest";
import { computeClaim, extractClaimId, findClaim, loadClaims } from "../src/claims";

const claims = loadClaims();

describe("claim rules", () => {
  it("computes CLM-1001 hotel over-cap", () => {
    const calc = computeClaim(findClaim(claims, "CLM-1001")!);
    expect(calc.claimed).toBe(3776);
    expect(calc.eligible).toBe(3686);
    expect(calc.reduction).toBe(90);
    const hotel = calc.items.find((x) => x.type === "hotel")!;
    expect(hotel.eligible).toBe(1950);
    expect(hotel.reduction).toBe(90);
  });

  it("computes CLM-1002 entertainment per-head cap", () => {
    const calc = computeClaim(findClaim(claims, "CLM-1002")!);
    expect(calc.claimed).toBe(920);
    expect(calc.eligible).toBe(600);
    expect(calc.reduction).toBe(320);
    expect(calc.entertainment?.eligible).toBe(600);
  });

  it("rejects personal-invoice local transport in CLM-1003", () => {
    const calc = computeClaim(findClaim(claims, "CLM-1003")!);
    expect(calc.claimed).toBe(2278);
    expect(calc.eligible).toBe(2120);
    expect(calc.reduction).toBe(158);
    const taxi = calc.items.find((x) => x.type === "local_transport")!;
    expect(taxi.eligible).toBe(0);
    expect(taxi.notes.join(" ")).toContain("个人");
  });

  it("accepts clean CLM-1004", () => {
    const calc = computeClaim(findClaim(claims, "CLM-1004")!);
    expect(calc.claimed).toBe(2220);
    expect(calc.eligible).toBe(2220);
    expect(calc.reduction).toBe(0);
  });

  it("extracts claim ids", () => {
    expect(extractClaimId("报销单 clm 1003 为什么不能报")).toBe("CLM-1003");
    expect(extractClaimId("你好")).toBeNull();
  });
});
