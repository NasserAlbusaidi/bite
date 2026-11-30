import { useEffect, useMemo, useRef, useState } from "react";
import { useFetchers, useNavigation } from "react-router";
import { adminApi } from "./api";
import type { SetupStatus } from "./contracts";
import {
	GUIDE_EVENT,
	type GuideStep,
	guideSteps,
	needsCheck,
	savedStatus,
	saveStatus,
	tickedSteps,
} from "./setup-guide";

/** Pages where a setup step can be done without a form the shell can see. */
const STEP_PAGES = /^\/(menu|staff|devices|locations)(\/|$)/;

const isWrite = (method: string | undefined) =>
	!!method && method.toUpperCase() !== "GET";

// Two askers at the same moment (the shell mounting twice on first load)
// share one request.
const asking = new Map<string, Promise<SetupStatus>>();
function checkOnce(locationId: string): Promise<SetupStatus> {
	let p = asking.get(locationId);
	if (!p) {
		p = adminApi()
			.setupStatus(locationId)
			.finally(() => asking.delete(locationId));
		asking.set(locationId, p);
	}
	return p;
}

export type SetupGuideState = {
	/** Undefined until the first answer for this branch. */
	steps: GuideStep[] | undefined;
	/** The last check failed and there is nothing saved to show. */
	failed: boolean;
	retry: () => void;
};

/**
 * Setup progress for the sidebar card, kept cheap:
 * - one small request (GET /locations/:id/setup), never the menu or staff;
 * - drawn from the last answer saved in this browser, so it shows at once;
 * - asked again only while steps are open: on a branch switch, after a save,
 *   and on leaving a page where a step can be done;
 * - once every step is done the server is never asked again. The setup page
 *   corrects the saved answer either way whenever it is opened.
 */
export function useSetupGuide(
	locationId: string | undefined,
	pathname: string,
): SetupGuideState {
	// Bumped when saved progress or ticks change (GUIDE_EVENT).
	const [version, setVersion] = useState(0);
	const [ask, setAsk] = useState(0);
	const [failedFor, setFailedFor] = useState<string | null>(null);

	useEffect(() => {
		const bump = () => setVersion((v) => v + 1);
		window.addEventListener(GUIDE_EVENT, bump);
		return () => window.removeEventListener(GUIDE_EVENT, bump);
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: version re-reads what was saved
	const steps = useMemo(() => {
		if (!locationId) return undefined;
		const status = savedStatus(locationId);
		return status
			? guideSteps(locationId, status, tickedSteps(locationId))
			: undefined;
	}, [locationId, version]);

	// A save just finished (form or fetcher): a step may have been done.
	const navigation = useNavigation();
	const fetchers = useFetchers();
	const saving =
		isWrite(navigation.formMethod) ||
		fetchers.some((f) => isWrite(f.formMethod));
	const wasSaving = useRef(false);
	useEffect(() => {
		if (wasSaving.current && !saving) setAsk((n) => n + 1);
		wasSaving.current = saving;
	}, [saving]);

	// Leaving a page where steps get done (a tablet connecting, a direct save).
	const lastPath = useRef(pathname);
	useEffect(() => {
		if (lastPath.current !== pathname && STEP_PAGES.test(lastPath.current)) {
			setAsk((n) => n + 1);
		}
		lastPath.current = pathname;
	}, [pathname]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `ask` asks again
	useEffect(() => {
		if (!locationId) return;
		if (!needsCheck(locationId)) return;
		let gone = false;
		checkOnce(locationId)
			.then((status) => {
				if (gone) return;
				saveStatus(locationId, status);
				setFailedFor(null);
			})
			.catch(() => {
				// With saved progress the card keeps showing it and the next
				// check corrects it; with none, the card says so and offers a retry.
				if (!gone) setFailedFor(locationId);
			});
		return () => {
			gone = true;
		};
	}, [locationId, ask]);

	return {
		steps,
		failed: !steps && !!locationId && failedFor === locationId,
		retry: () => setAsk((n) => n + 1),
	};
}
