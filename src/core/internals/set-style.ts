import type { StyleValue } from "../element-common.js";
import { watch } from "../signals.js";

type StyleHandler = (name: string, value: unknown) => void;

function watchStyle(value: StyleValue, handler: StyleHandler): void {
	watch(value, value => {
		if (Array.isArray(value)) {
			const overrides: string[][] = [];
			for (let i = value.length - 1; i >= 0; i--) {
				const self: string[] = [];
				overrides[i] = self;
				watchStyle(value[i], (name, value) => {
					if (!self.includes(name)) {
						self.push(name);
					}
					if (!overrides.some((override, o) => o > i && override.includes(name))) {
						handler(name, value);
					}
				});
			}
		} else if (value) {
			for (const name in value) {
				watch(value[name], value => handler(name, value));
			}
		}
	});
}

export function setStyle(elem: Element, value: StyleValue): void {
	const style = (elem as HTMLElement).style;
	watchStyle(value, style.setProperty.bind(style) as StyleHandler);
}
