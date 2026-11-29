/**
 * One JSON object per line on stdout (errors on stderr), for whatever
 * collects the container's output. No dependency: the shape is the contract.
 *
 * Never log bodies, tokens, PINs or full URLs: guest order links and
 * connect codes are bearer secrets. Log the route pattern instead.
 */
export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;
export type Logger = (level: LogLevel, msg: string, fields?: LogFields) => void;

export function errorFields(err: unknown): LogFields {
	if (err instanceof Error) {
		const e = err as Error & { code?: unknown; cause?: unknown };
		return {
			err: {
				name: e.name,
				message: e.message,
				...(e.code === undefined ? {} : { code: e.code }),
				stack: e.stack,
				...(e.cause === undefined ? {} : { cause: String(e.cause) }),
			},
		};
	}
	return { err: { message: String(err) } };
}

export function jsonLogger(
	out: (line: string) => void = (l) => process.stdout.write(`${l}\n`),
	errOut: (line: string) => void = (l) => process.stderr.write(`${l}\n`),
): Logger {
	return (level, msg, fields) => {
		const line = JSON.stringify({
			t: new Date().toISOString(),
			level,
			msg,
			...fields,
		});
		(level === "error" ? errOut : out)(line);
	};
}

/** Tests and anything that wants silence. */
export const nullLogger: Logger = () => {};
