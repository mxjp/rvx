const iters = 1000;

export const multiplier = iters * 3;

/** @param {import("rvx")} */
export function create({ $, computed, dispatch, watch }) {
	return () => {
		const a0 = $(0);
		const a1 = $(1);
		const a2 = $(2);
		const a3 = $(3);

		const b0 = computed(() => a0.value + a1.value);
		const b1 = computed(() => a1.value + a2.value);
		const b2 = computed(() => a2.value + a3.value);

		const c0 = computed(() => b0() + b1());
		const c1 = computed(() => b1() + b2());

		watch(() => c0() + c1());

		for (let i = 0; i < iters; i++) {
			a0.value++;
			dispatch();

			a1.value++;
			a2.value++;
			dispatch();

			a0.value++;
			a1.value++;
			a2.value++;
			a3.value++;
			dispatch();
		}
	};
}
