import { useRef, useState } from "react";
import type { SelectedPart } from "@/features/studio/StudioFurniture";
import type { OpeningSel } from "@/components/studio/WallOpenings";
import { useFixtureSelection, type FixtureSel } from "@/features/studio/fixtureSelection";
import { usePipeSelection, type PipeSel } from "@/features/studio/pipeSelection";
import { useDropHiddenSelection } from "./useDropHiddenSelection";

/** A rail's or machine's selection (PR2) lives in a store, the canvas's meshes set it: dropped with the rest. */
const dropFixture = () => {
  useFixtureSelection.getState().select(null);
  usePipeSelection.getState().select(null);   // a pipe's selection (PR4) goes wherever a fixture's does
};

/**
 * Mutually-exclusive selection across object types. Five independent
 * selection states exist in the 3D studio: furniture, a furniture sub-part,
 * a door/window (opening editor layer), a door/window (separate WallOpenings
 * drag layer), and a ceiling light. They used to be set independently, so
 * selecting one never cleared the others — e.g. a ceiling light's live
 * wall-distance dimension labels stayed on screen after the user went on to
 * select an unrelated piece of furniture.
 *
 * These wrappers make a real (non-null) selection of one type clear all the
 * others. Deselecting (passing null) intentionally does NOT touch sibling
 * state — e.g. a delete button calling onSelect(null) shouldn't also wipe an
 * unrelated selection.
 *
 * Split out of ThreeDPage.tsx — see that file's header comment for the full
 * picture.
 */
export function useExclusiveSelection() {
  const [plumbingTarget, setPlumbingTarget] = useState<string | null>(null);
  const [selectedFurId, setSelectedFurId] = useState<string | null>(null);
  const [selectedPart, setSelectedPart] = useState<SelectedPart | null>(null);
  const [selectedDoorId, setSelectedDoorId] = useState<string | null>(null);
  const [selectedLightId, setSelectedLightId] = useState<string | null>(null);
  const [selOpening, setSelOpening] = useState<OpeningSel | null>(null);

  // A piece that stops being drawn lets go of the selection, its part's too: the Delete key must not
  // reach what the user cannot see.
  useDropHiddenSelection(selectedFurId, setSelectedFurId);
  useDropHiddenSelection(selectedPart?.itemId ?? null, setSelectedPart);

  // Live refs for consumers (e.g. keyboard shortcuts) that need the current
  // value without resubscribing an effect on every selection change.
  const selectedFurIdRef = useRef<string | null>(null);
  selectedFurIdRef.current = selectedFurId;
  const selectedPartRef = useRef<SelectedPart | null>(null);
  selectedPartRef.current = selectedPart;

  function selectFurniture(id: string | null) {
    setSelectedFurId(id);
    if (id !== null) { setPlumbingTarget(null); setSelectedPart(null); setSelectedDoorId(null); setSelectedLightId(null); setSelOpening(null); dropFixture(); }
  }
  function selectFurniturePart(part: SelectedPart | null) {
    setSelectedPart(part);
    if (part !== null) { setPlumbingTarget(null); setSelectedFurId(null); setSelectedDoorId(null); setSelectedLightId(null); setSelOpening(null); dropFixture(); }
  }
  function selectDoor(id: string | null) {
    setSelectedDoorId(id);
    if (id !== null) { setPlumbingTarget(null); setSelectedFurId(null); setSelectedPart(null); setSelectedLightId(null); setSelOpening(null); dropFixture(); }
  }
  function selectLight(id: string | null) {
    setSelectedLightId(id);
    if (id !== null) { setPlumbingTarget(null); setSelectedFurId(null); setSelectedPart(null); setSelectedDoorId(null); setSelOpening(null); dropFixture(); }
  }
  function selectOpening(sel: OpeningSel | null) {
    setSelOpening(sel);
    if (sel !== null) { setPlumbingTarget(null); setSelectedFurId(null); setSelectedPart(null); setSelectedDoorId(null); setSelectedLightId(null); dropFixture(); }
  }

  /** A towel rail or machine (PR2): a tap selects it as one selects furniture. */
  function selectFixture(sel: FixtureSel) {
    setPlumbingTarget(null);
    setSelectedFurId(null); setSelectedPart(null); setSelectedDoorId(null); setSelectedLightId(null); setSelOpening(null);
    usePipeSelection.getState().select(null);
    useFixtureSelection.getState().select(sel);
  }

  /** A pipe (PR4): a tap on one selects it, and closes whatever else was up, a fixture's card too. */
  function selectPipe(sel: PipeSel) {
    setPlumbingTarget(null);
    setSelectedFurId(null); setSelectedPart(null); setSelectedDoorId(null); setSelectedLightId(null); setSelOpening(null);
    useFixtureSelection.getState().select(null);
    usePipeSelection.getState().select(sel);
  }

  /** Clears every selection at once — used by the canvas's onPointerMissed. */
  function clearAll() {
    setPlumbingTarget(null);
    setSelectedFurId(null);
    setSelectedPart(null);
    setSelectedDoorId(null);
    setSelectedLightId(null);
    setSelOpening(null);
    dropFixture();
  }

  return {
    selectedFurId, setSelectedFurId, selectedFurIdRef,
    selectedPart, setSelectedPart, selectedPartRef,
    selectedDoorId, setSelectedDoorId,
    selectedLightId, setSelectedLightId,
    selOpening, setSelOpening,
    selectFurniture, selectFurniturePart, selectDoor, selectLight, selectOpening, selectFixture, selectPipe,
    plumbingTarget, selectPlumbingTarget: (id: string) => { clearAll(); setPlumbingTarget(id); },
    clearAll,
  };
}
