import { expect, it } from "vitest";
import { floorCorner, levelPlan, validPlan } from "./panorama";
import { areaMm2 } from "./geometry";

it("recovers a square from four floor rays and camera height", () => {
  const points = [1,3,5,7].map(n => floorCorner(n*Math.PI/4, -Math.atan(1.5/Math.sqrt(8)), 150)!);
  expect(validPlan(points)).toBe(true);
  const level = levelPlan([{x:0,z:-2000},{x:2000,z:0},{x:0,z:2000},{x:-2000,z:0}]);
  expect(level[0].z).toBe(level[1].z);
  expect(validPlan(level)).toBe(true);
  expect(areaMm2(points)).toBe(16_000_000);
  expect(validPlan([points[0],points[2],points[1],points[3]])).toBe(false);
  expect(validPlan([...points,points[0]])).toBe(false);
});
it("rejects horizon, invalid height and malformed route state", () => {
  expect(floorCorner(0,0,150)).toBeNull();
  expect(floorCorner(0,-1,0)).toBeNull();
  expect(validPlan([null,{},3])).toBe(false);
});
