import { createContext, useContext } from "react";
import { ROOM_DAYLIGHT_LAMP_GAIN } from "@/lib/roomLightRig";

/**
 * What the room's lamps (the default array and the user's own) are multiplied by.
 *
 * With the daylight rig on, `ROOM_DAYLIGHT_LAMP_GAIN`: the fills are calibrated so a surface
 * shows at its own colour, and a lamp at full strength would brighten the floor a third past it
 * (lib/roomLightRig, step 4). With the scene light off the lamps are the only light and keep
 * their full strength, so `ThreeDCanvasScene` provides 1 there. The default is the daylight value
 * because every other view that mounts lamps (shared room, walkthrough) runs the daylight rig.
 *
 * A context rather than a prop because the lamps are drawn three components deep from the one
 * place that knows whether the scene light is on. It is provided inside the <Canvas>, which is
 * the only side of the R3F reconciler boundary it is read on.
 */
export const LampGainContext = createContext<number>(ROOM_DAYLIGHT_LAMP_GAIN);

export function useLampGain(): number {
  return useContext(LampGainContext);
}
