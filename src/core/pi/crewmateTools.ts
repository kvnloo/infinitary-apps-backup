import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { bindTools, type CrewmateTool, type ServedToolDelegate } from "../session/tools";
import { crewmateToolsFor } from "./crewmateTaskTools";
import { piToolsOf } from "./toolSpec";

/**
 * The Pi placement of the shared crewmate spec. Keep the SDK generator
 * here, not in the spec: Claude reads that same spec without loading Pi.
 */
export function createCrewmateTools(
  delegate: ServedToolDelegate,
  tools: readonly CrewmateTool[] = crewmateToolsFor(),
): ToolDefinition[] {
  return piToolsOf(bindTools(tools, delegate));
}
