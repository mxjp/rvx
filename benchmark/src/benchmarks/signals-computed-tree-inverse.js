const iters = 1000;

export const multiplier = iters * 8;

/** @param {import("rvx")} */
export function create({ $, computed, dispatch, watch }) {
	return () => {
		const a = $(0);

		const b0 = computed(() => a.value);
		const b1 = computed(() => a.value);

		const c0 = computed(() => b0());
		const c1 = computed(() => b0());
		const c2 = computed(() => b1());
		const c3 = computed(() => b1());

		for (let i = 0; i < 2; i++) {
			watch(c0);
			watch(c1);
			watch(c2);
			watch(c3);
		}

		for (let i = 0; i < iters; i++) {
			a.value++;
			dispatch();
		}
	};
}
