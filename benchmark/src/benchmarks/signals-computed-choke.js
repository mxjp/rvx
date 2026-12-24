const iters = 500;
const count = 100;

export const multiplier = iters * count;

/** @param {import("rvx")} */
export function create({ $, computed, dispatch, watch }) {
	return () => {
		const inputs = [];
		for (let i = 0; i < count; i++) {
			inputs.push($(i));
		}

		const choke = computed(() => {
			let sum = 0;
			for (let i = 0; i < inputs.length; i++) {
				sum += inputs[i].value;
			}
			return sum;
		});

		for (let i = 0; i < count; i++) {
			watch(choke, () => {});
		}

		for (let i = 0; i < iters; i++) {
			inputs[i % inputs.length].value++;
			dispatch();
		}
	};
}
