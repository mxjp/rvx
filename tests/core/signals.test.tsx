import { deepStrictEqual, strictEqual, throws } from "node:assert";
import test, { suite } from "node:test";
import { $, $obj, capture, computed, computedObj, Context, dispatch, eq, isTracking, leak, map, schedule, teardown, TeardownHook, trigger, TriggerPipe, untrack, watch, watchUpdates } from "rvx";
import { assertEvents, causesRejection, lifecycleEvent, withMsg } from "../common.js";

await suite("signals", async () => {
	await test("inert usage", () => {
		const signal = $(42);
		strictEqual(signal.value, 42);

		signal.value = 7;
		strictEqual(signal.value, 7);

		const signal2 = $([1]);
		deepStrictEqual(signal2.value, [1]);

		signal2.value.push(2);
		deepStrictEqual(signal2.value, [1, 2]);

		signal.access();
		signal.notify();
		dispatch();
	});

	await test("pipe", () => {
		const a = $(42);
		const c = a.pipe(b => {
			strictEqual(a, b);
			return 7;
		});
		strictEqual(c, 7);
	});

	await test("inert get", () => {
		const events: unknown[] = [];
		const a = $(1);
		const b = $(1);
		leak(() => {
			watch(() => a.value + b.inert, value => {
				events.push(value);
			});
		});
		assertEvents(events, [2]);
		b.value++;
		dispatch();
		assertEvents(events, []);
		a.value++;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, [4]);
	});

	await test("inert set", () => {
		const events: unknown[] = [];
		const signal = $(0);
		leak(() => {
			watch(signal, value => {
				events.push(value);
			});
		});
		assertEvents(events, [0]);
		signal.value++;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, [1]);
		signal.inert++;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, []);
		signal.value++;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, [3]);
	});

	await suite("immediate side effects", async () => {
		await test("watch", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(signal, value => {
					lifecycleEvent(events, `${value}`);
					if (signal.value < 3) {
						signal.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:1", "e:1", "s:2", "e:2", "s:3"]);
			dispose();
			assertEvents(events, ["e:3"]);
		});

		await test("watch (duplicate updates)", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(signal, value => {
					lifecycleEvent(events, `${value}`);
					if (signal.value < 5) {
						signal.value++;
						signal.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:2", "e:2", "s:4", "e:4", "s:6"]);
			dispose();
			assertEvents(events, ["e:6"]);
		});

		await test("watch (multiple signals)", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(0);
			const dispose = capture(() => {
				watch(() => a.value + b.value, value => {
					lifecycleEvent(events, `${value}`);
					if (value < 5) {
						a.value++;
						b.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:2", "e:2", "s:4", "e:4", "s:6"]);
			dispose();
			assertEvents(events, ["e:6"]);
		});

		await test("effect", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(() => {
					lifecycleEvent(events, `${signal.value}`);
					if (signal.value < 3) {
						signal.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:1", "e:1", "s:2", "e:2", "s:3"]);
			dispose();
			assertEvents(events, ["e:3"]);
		});

		await test("effect (duplicate updates)", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(() => {
					lifecycleEvent(events, `${signal.value}`);
					if (signal.value < 5) {
						signal.value++;
						signal.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:2", "e:2", "s:4", "e:4", "s:6"]);
			dispose();
			assertEvents(events, ["e:6"]);
		});

		await test("effect (multiple signals)", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(0);
			const dispose = capture(() => {
				watch(() => {
					const value = a.value + b.value;
					lifecycleEvent(events, `${value}`);
					if (value < 5) {
						a.value++;
						b.value++;
					}
				});
			});
			assertEvents(events, ["s:0"]);
			dispatch();
			assertEvents(events, ["e:0", "s:2", "e:2", "s:4", "e:4", "s:6"]);
			dispose();
			assertEvents(events, ["e:6"]);
		});

		await test("interleaved effect updates", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $obj();

			leak(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					events.push(`a:${a.value}`);
					if (a.value < 3) {
						b.notify();
						dispatch();
					}
					events.push("a:end");
				});
				assertEvents(events, ["a:0", "a:end"]);

				watch(() => {
					strictEqual(isTracking(), true);
					events.push(`b:start`);
					b.access();
					untrack(() => a.value++);
					dispatch();
					events.push("b:end");
				});

				assertEvents(events, [
					"b:start",
						"a:1",
						// (notify b)
						"a:end",
					"b:end",
					"b:start",
						"a:2",
						// (notify b)
						"a:end",
					"b:end",
					"b:start",
						"a:3",
						"a:end",
					"b:end",
				]);
			});
		});

		await test("interleaved effect updates, deferred dispatch", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $obj();

			leak(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					events.push(`a:${a.value}`);
					if (a.value < 3) {
						b.notify();
					}
					events.push("a:end");
				});
				assertEvents(events, ["a:0", "a:end"]);

				watch(() => {
					strictEqual(isTracking(), true);
					events.push(`b:start`);
					b.access();
					untrack(() => a.value++);
					events.push("b:end");
				});
				assertEvents(events, ["b:start", "b:end"]);

				dispatch();
				assertEvents(events, [
					"a:1",
					"a:end",

					"b:start",
					"b:end",

					"a:2",
					"a:end",

					"b:start",
					"b:end",

					"a:3",
					"a:end",
				]);
			});
		});

		await test("interleaved watch updates", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $obj();

			leak(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					return a.value;
				}, value => {
					strictEqual(isTracking(), false);
					events.push(`a:${value}`);
					if (value < 3) {
						b.notify();
						dispatch();
					}
					events.push("a:end");
				});
				assertEvents(events, ["a:0", "a:end"]);

				watch(() => {
					strictEqual(isTracking(), true);
					b.access();
				}, () => {
					strictEqual(isTracking(), false);
					events.push(`b:start`);
					b.access();
					untrack(() => a.value++);
					dispatch();
					events.push("b:end");
				});

				assertEvents(events, [
					"b:start",
						"a:1",
						// (notify b)
						"a:end",
					"b:end",
					"b:start",
						"a:2",
						// (notify b)
						"a:end",
					"b:end",
					"b:start",
						"a:3",
						"a:end",
					"b:end",
				]);
			});
		});

		await test("interleaved watch updates, deferred dispatch", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $obj();

			leak(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					return a.value;
				}, value => {
					strictEqual(isTracking(), false);
					events.push(`a:${value}`);
					if (value < 3) {
						b.notify();
					}
					events.push("a:end");
				});
				assertEvents(events, ["a:0", "a:end"]);

				watch(() => {
					strictEqual(isTracking(), true);
					b.access();
				}, () => {
					strictEqual(isTracking(), false);
					events.push(`b:start`);
					b.access();
					untrack(() => a.value++);
					events.push("b:end");
				});
				assertEvents(events, ["b:start", "b:end"]);

				dispatch();
				assertEvents(events, [
					"a:1",
					"a:end",

					"b:start",
					"b:end",

					"a:2",
					"a:end",

					"b:start",
					"b:end",

					"a:3",
					"a:end",
				]);
			});
		});

		await test("effect self disposal", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(() => {
					if (signal.value > 0) {
						const value = signal.value;
						events.push(`s:${value}`);
						signal.value++;
						dispatch();
						if (value > 2) {
							events.push("dispose");
							dispose();
						}
						events.push(`e:${value}`);
					}
				});
			});
			assertEvents(events, []);
			signal.value = 1;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [
				"s:1",
				"e:1",
				"s:2",
				"e:2",
				"s:3",
				"dispose",
				"e:3",
			]);
		});

		await test("effect self disposal, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(() => {
					if (signal.value > 0) {
						const value = signal.value;
						events.push(`s:${value}`);
						signal.value++;
						if (value > 2) {
							events.push("dispose");
							dispose();
						}
						events.push(`e:${value}`);
					}
				});
			});
			assertEvents(events, []);
			signal.value = 1;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [
				"s:1",
				"e:1",
				"s:2",
				"e:2",
				"s:3",
				"dispose",
				"e:3",
			]);
		});

		await test("watch self disposal", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(signal, value => {
					if (value > 0) {
						events.push(`s:${value}`);
						signal.value++;
						dispatch();
						if (value > 2) {
							events.push("dispose");
							dispose();
						}
						events.push(`e:${value}`);
					}
				});
			});
			assertEvents(events, []);
			signal.value = 1;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [
				"s:1",
				"e:1",
				"s:2",
				"e:2",
				"s:3",
				"dispose",
				"e:3",
			]);
		});

		await test("watch self disposal, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const dispose = capture(() => {
				watch(signal, value => {
					if (value > 0) {
						events.push(`s:${value}`);
						signal.value++;
						if (value > 2) {
							events.push("dispose");
							dispose();
						}
						events.push(`e:${value}`);
					}
				});
			});
			assertEvents(events, []);
			signal.value = 1;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [
				"s:1",
				"e:1",
				"s:2",
				"e:2",
				"s:3",
				"dispose",
				"e:3",
			]);
		});
	});

	await test("access cycles", () => {
		const a = $(false);
		const b = $(7);
		const events: unknown[] = [];

		strictEqual(isTracking(), false);
		leak(() => watch(() => {
			strictEqual(isTracking(), true);
			return a.value ? b.value : 0;
		}, value => {
			strictEqual(isTracking(), false);
			events.push(value);
		}));
		strictEqual(isTracking(), false);

		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, [0]);

		b.value = 3;
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		dispatch();
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		a.value = true;
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		dispatch();
		strictEqual(a.active, true);
		strictEqual(b.active, true);
		assertEvents(events, [3]);

		b.value = 42;
		strictEqual(a.active, true);
		strictEqual(b.active, true);
		assertEvents(events, []);

		dispatch();
		strictEqual(a.active, true);
		strictEqual(b.active, true);
		assertEvents(events, [42]);

		a.value = false;
		strictEqual(a.active, true);
		strictEqual(b.active, true);
		assertEvents(events, []);

		dispatch();
		strictEqual(b.active, false);
		assertEvents(events, [0]);

		b.value = 2;
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		dispatch();
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		a.value = true;
		strictEqual(a.active, true);
		strictEqual(b.active, false);
		assertEvents(events, []);

		dispatch();
		strictEqual(a.active, true);
		strictEqual(b.active, true);
		assertEvents(events, [2]);
	});

	await test("same values", () => {
		const events: unknown[] = [];
		const signal = $(42);
		leak(() => watch(signal, value => {
			events.push(value);
		}));
		assertEvents(events, [42]);
		signal.value = 7;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, [7]);
		signal.value = 7;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, []);
		signal.value = NaN;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, [NaN]);
		signal.value = NaN;
		assertEvents(events, []);
		dispatch();
		assertEvents(events, []);
	});

	await test("custom eq", () => {
		const events: unknown[] = [];
		const signal = $<string | number>(1, eq((prev, next) => prev == next));
		leak(() => watch(signal, value => {
			events.push(value);
		}));
		assertEvents(events, [1]);
		signal.value = "1";
		strictEqual(signal.inert, "1");
		assertEvents(events, []);
		dispatch();
		assertEvents(events, []);
		signal.value = "2";
		assertEvents(events, []);
		dispatch();
		assertEvents(events, ["2"]);
	});

	await suite("object signals", async () => {
		await test("in-place update", () => {
			const events: unknown[] = [];
			const map = $obj(new Map<string, number>());
			strictEqual(map.active, false);

			leak(() => watch(() => Array.from(map.value), entries => {
				events.push(entries);
			}));
			assertEvents(events, [[]]);
			strictEqual(map.active, true);

			map.inert.set("a", 1);
			map.inert.set("b", 2);
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);

			map.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [[["a", 1], ["b", 2]]]);
		});

		await test("unchanged notify", () => {
			const events: unknown[] = [];
			const items = $obj([1, 2, 3]);
			leak(() => watch(() => {
				events.push("expr");
				return items.value.length;
			}, length => {
				events.push(length);
			}));
			assertEvents(events, ["expr", 3]);

			items.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["expr", 3]);
		});

		await test("computed chain", () => {
			const events: unknown[] = [];
			const items = $obj(new Map([["a", 1], ["b", 2]]));
			const size = computed(() => {
				events.push("compute");
				return items.value.size;
			});

			leak(() => watch(size, value => {
				events.push(value);
			}));
			assertEvents(events, ["compute", 2]);

			items.inert.set("a", 3);
			items.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute"]);

			items.inert.set("c", 4);
			items.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", 3]);
		});

		await test("replace value", () => {
			const events: unknown[] = [];
			const initial = [1];
			const signal = $obj(initial);
			leak(() => watch(() => signal.value.length, length => {
				events.push(length);
			}));
			assertEvents(events, [1]);

			signal.value = initial;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);

			signal.value = [1, 2];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [2]);
		});

		await test("manual access", () => {
			const events: unknown[] = [];
			const signal = $obj();
			strictEqual(signal.inert, undefined);

			let outerValue = 0;
			leak(() => watch(() => {
				signal.access();
				return outerValue;
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [0]);

			outerValue++;
			assertEvents(events, []);
			signal.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [1]);
		});
	});

	await suite("computedObj", async () => {
		await test("in-place update", () => {
			const events: unknown[] = [];
			const words = $(["example", "foo", "bar"]);
			const lengths = computedObj((update, value: number[]) => {
				events.push("compute");
				const current = words.value;
				let changed = false;
				for (let i = 0; i < current.length; i++) {
					if (value[i] !== current[i].length) {
						value[i] = current[i].length;
						changed = true;
					}
				}
				if (value.length !== current.length) {
					value.length = current.length;
					changed = true;
				}
				if (changed) {
					update(value);
				}
			}, []);

			leak(() => watch(lengths, value => {
				events.push(value.slice());
			}));
			assertEvents(events, ["compute", [7, 3, 3]]);

			const identity = lengths();

			words.value = ["abcdefg", "xyz", "uvw"];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute"]);

			words.value = ["abcdefg", "xyz", "uvw", "a"];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", [7, 3, 3, 1]]);

			words.value = ["a"];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", [1]]);

			words.value = ["a", "bc"];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", [1, 2]]);

			strictEqual(lengths(), identity);
		});

		await test("skipped update", () => {
			const events: unknown[] = [];
			const source = $([1]);
			const size = computedObj((update, value: number[]) => {
				events.push("compute");
				if (value.length !== source.value.length) {
					value.length = 0;
					value.push(source.value.length);
					update(value);
				}
			}, []);

			leak(() => watch(size, value => {
				events.push(value.slice());
			}));
			assertEvents(events, ["compute", [1]]);

			source.value = [2];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute"]);

			source.value = [2, 3];
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", [2]]);
		});

		await test("replace value", () => {
			const events: unknown[] = [];
			const trigger = $(0);
			let next = 0;
			const array = computedObj((update, value: number[]) => {
				events.push("compute");
				update([...value, trigger.value + next++]);
			}, []);

			leak(() => watch(array, value => {
				events.push(value.slice());
			}));
			assertEvents(events, ["compute", [0]]);

			const first = array();
			trigger.value = 1;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", [0, 2]]);
			strictEqual(array() === first, false);
		});

		await test("lazy & no initial value", () => {
			const events: unknown[] = [];
			const source = $([2]);
			const map = computedObj((update, value?: Map<number, number>) => {
				events.push(value === undefined ? undefined : Array.from(value));
				const result = value ?? new Map<number, number>();
				for (const item of source.value) {
					result.set(item, item * 2);
				}
				update(result);
			}) as () => Map<number, number>;
			assertEvents(events, []);

			strictEqual(untrack(map).get(2), 4);
			assertEvents(events, [undefined]);

			source.value = [3];
			strictEqual(untrack(map).get(3), 6);
			strictEqual(untrack(map).get(2), 4);
			assertEvents(events, [[[2, 4]]]);
		});
	});

	await suite("watch", async () => {
		await test("static", () => {
			const events: unknown[] = [];
			strictEqual(isTracking(), false);
			watch(42, value => {
				events.push(value);
			});
			strictEqual(isTracking(), false);
			assertEvents(events, [42]);
			dispatch();
			assertEvents(events, []);
		});

		await test("signal & dispose", () => {
			const events: unknown[] = [];
			const signal = $(42);
			strictEqual(signal.active, false);
			const dispose = capture(() => {
				strictEqual(isTracking(), false);
				watch(signal, value => {
					events.push(value);
				});
				strictEqual(isTracking(), false);
				strictEqual(signal.active, true);
			});
			assertEvents(events, [42]);

			signal.value = 7;
			assertEvents(events, []);
			dispatch();
			strictEqual(signal.active, true);
			assertEvents(events, [7]);

			signal.value = 8;
			assertEvents(events, []);
			dispatch();
			strictEqual(signal.active, true);
			assertEvents(events, [8]);

			dispose();
			strictEqual(signal.active, false);
			signal.value = 9;
			strictEqual(signal.active, false);
			assertEvents(events, []);
			dispatch();
			strictEqual(signal.active, false);
			assertEvents(events, []);
		});

		await test("function & batch", () => {
			const events: unknown[] = [];
			const a = $("a");
			const b = $(1);
			strictEqual(a.active, false);
			strictEqual(b.active, false);
			strictEqual(isTracking(), false);
			leak(() => watch(() => {
				strictEqual(isTracking(), true);
				return a.value + b.value;
			}, value => {
				strictEqual(isTracking(), false);
				events.push(value);
			}));
			strictEqual(isTracking(), false);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			assertEvents(events, ["a1"]);

			dispatch();
			assertEvents(events, []);

			a.value = "b";
			strictEqual(a.active, true);
			assertEvents(events, []);
			dispatch();
			strictEqual(a.active, true);
			assertEvents(events, ["b1"]);

			b.value = 2;
			strictEqual(b.active, true);
			assertEvents(events, []);
			dispatch();
			strictEqual(b.active, true);
			assertEvents(events, ["b2"]);

			strictEqual(isTracking(), false);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			a.value = "c";
			b.value = 3;
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			assertEvents(events, []);
			strictEqual(isTracking(), false);

			dispatch();
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			assertEvents(events, ["c3"]);
			strictEqual(isTracking(), false);
		});

		await test("leak expression", () => {
			const events: unknown[] = [];
			const signal = $(42);
			leak(() => watch(() => {
				leak(() => {
					teardown(() => {
						throw new Error();
					});
				});
				return signal.value;
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [42]);

			const dispose = capture(() => {
				signal.value = 7;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, [7]);
			});
			assertEvents(events, []);
			dispose();
			assertEvents(events, []);
		});

		await test("capture callback", () => {
			const events: unknown[] = [];
			const signal = $(1);

			const dispose = capture(() => {
				watch(signal, value => {
					teardown(() => {
						events.push(`-${value}`);
					});
					events.push(`+${value}`);
				});
			});

			assertEvents(events, ["+1"]);
			dispatch();
			assertEvents(events, []);

			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["-1", "+2"]);

			dispose();
			assertEvents(events, ["-2"]);
			dispatch();
			assertEvents(events, []);

			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
		});

		await test("access isolation (expr)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			let innerHook: TeardownHook | undefined;
			leak(() => {
				watch(() => {
					events.push("o");
					innerHook?.();
					innerHook = capture(() => {
						strictEqual(isTracking(), true);
						watch(() => {
							strictEqual(isTracking(), true);
							events.push("i");
							return inner.value;
						}, value => {
							strictEqual(isTracking(), false);
							events.push(`i${value}`);
						});
					});
					return outer.value;
				}, value => {
					events.push(`o${value}`);
				});
			});
			assertEvents(events, ["o", "i", "i1", "o1"]);
			dispatch();
			assertEvents(events, []);
			inner.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["i", "i2"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "i", "i2", "o2"]);
		});

		await test("access isolation (callback)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			let innerHook: TeardownHook | undefined;
			leak(() => {
				watch(() => {
					events.push("o");
					innerHook?.();
					innerHook = capture(() => {
						strictEqual(isTracking(), true);
						watch(() => {
							strictEqual(isTracking(), true);
							events.push("i");
						}, () => {
							strictEqual(isTracking(), false);
							events.push(`i${inner.value}`);
						});
					});
					return outer.value;
				}, value => {
					events.push(`o${value}`);
				});
			});
			assertEvents(events, ["o", "i", "i1", "o1"]);
			inner.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "i", "i2", "o2"]);
		});

		await test("access isolation (teardown)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			leak(() => {
				watch(inner, value => {
					strictEqual(isTracking(), false);
					events.push(`s${value}`);
					teardown(() => {
						strictEqual(isTracking(), false);
						events.push(`e${value}`);
					});
				}),
				watch(() => {
					strictEqual(isTracking(), true);
					events.push("o");
					inner.value = untrack(() => inner.value) + 1;
					dispatch();
					return outer.value;
				}, value => {
					strictEqual(isTracking(), false);
					events.push(`o${value}`);
				});
			});
			assertEvents(events, ["s1", "o", "e1", "s2", "o1"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "e2", "s3", "o2"]);
		});

		await test("access isolation (teardown, deferred dispatch)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			leak(() => {
				watch(inner, value => {
					strictEqual(isTracking(), false);
					events.push(`s${value}`);
					teardown(() => {
						strictEqual(isTracking(), false);
						events.push(`e${value}`);
					});
				}),
				watch(() => {
					strictEqual(isTracking(), true);
					events.push("o");
					inner.value = untrack(() => inner.value) + 1;
					return outer.value;
				}, value => {
					strictEqual(isTracking(), false);
					events.push(`o${value}`);
				});
			});
			assertEvents(events, ["s1", "o", "o1"]);
			dispatch();
			assertEvents(events, ["e1", "s2"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "o2", "e2", "s3"]);
		});

		await test("re-entry tracking isolation", () => {
			const events: unknown[] = [];
			const signal = $obj();
			leak(() => {
				watch(() => {
					events.push("a");
					strictEqual(isTracking(), true);
					return signal.access();
				}, () => {
					strictEqual(isTracking(), false);
					events.push("b");
				});
				assertEvents(events, ["a", "b"]);
				dispatch();
				assertEvents(events, []);
				watch(() => {
					strictEqual(isTracking(), true);
					untrack(() => {
						strictEqual(isTracking(), false);
						signal.notify();
						dispatch();
						strictEqual(isTracking(), false);
					});
					strictEqual(isTracking(), true);
					assertEvents(events, ["a", "b"]);
				}, () => {});
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);
			});
		});

		await test("re-entry tracking isolation, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $obj();
			leak(() => {
				watch(() => {
					events.push("a");
					strictEqual(isTracking(), true);
					return signal.access();
				}, () => {
					strictEqual(isTracking(), false);
					events.push("b");
				});
				assertEvents(events, ["a", "b"]);
				dispatch();
				assertEvents(events, []);
				watch(() => {
					strictEqual(isTracking(), true);
					untrack(() => {
						strictEqual(isTracking(), false);
						signal.notify();
						strictEqual(isTracking(), false);
					});
					strictEqual(isTracking(), true);
					assertEvents(events, []);
				}, () => {});
				assertEvents(events, []);
				dispatch();
				assertEvents(events, ["a", "b"]);
			});
		});

		await test("context", () => {
			const events: unknown[] = [];
			const signal = $obj();

			const ctx = new Context<number | undefined>();
			ctx.provide(42, () => {
				leak(() => watch(() => {
					strictEqual(isTracking(), true);
					events.push(`e${ctx.current}`);
					strictEqual(isTracking(), true);
					signal.access();
				}, () => {
					events.push(`c${ctx.current}`);
				}));
			});

			assertEvents(events, ["e42", "c42"]);
			ctx.provide(7, () => {
				signal.notify();
				dispatch();
			});
			assertEvents(events, ["e42", "c42"]);
		});

		for (const inExpr of [false, true]) {
			await suite(`${inExpr ? "expression" : "callback"} error handling`, async () => {
				await test("immediate, no access", () => {
					leak(() => {
						throws(() => {
							watch(() => {
								if (inExpr) {
									throw new Error("e");
								}
							}, () => {
								throw new Error("c");
							});
						}, withMsg(inExpr ? "e" : "c"));
					});
				});

				await test("immediate, access", () => {
					const events: unknown[] = [];
					const signal = $(42);
					const dispose = capture(() => {
						watch(signal, value => {
							events.push(`a${value}`);
						});

						throws(() => {
							watch(() => {
								signal.access();
								if (inExpr) {
									throw new Error("e");
								}
							}, () => {
								throw new Error("c");
							});
						}, withMsg(inExpr ? "e" : "c"));

						watch(signal, value => {
							events.push(`b${value}`);
						});

						assertEvents(events, ["a42", "b42"]);
					});

					signal.value = 77;
					causesRejection(dispatch, withMsg(inExpr ? "e" : "c"));
					assertEvents(events, ["a77", "b77"]);

					signal.value = 11;
					causesRejection(dispatch, withMsg(inExpr ? "e" : "c"));
					assertEvents(events, ["a11", "b11"]);

					dispose();
					signal.value = 123;
					dispatch();
					assertEvents(events, []);
				});

				await test("deferred, access", () => {
					const events: unknown[] = [];
					const signal = $(42);

					const dispose = capture(() => {
						watch(() => {
							if (signal.value === 77 && inExpr) {
								throw new Error("e");
							}
							return signal.value;
						}, value => {
							if (value === 77) {
								throw new Error("c");
							}
							events.push(`v${value}`);
						});

						assertEvents(events, ["v42"]);
					});

					signal.value = 77;
					causesRejection(dispatch, withMsg(inExpr ? "e" : "c"));

					dispatch();
					assertEvents(events, []);

					signal.value = 123;
					dispatch();
					assertEvents(events, ["v123"]);

					dispose();
					signal.value = 1234;
					dispatch();
					assertEvents(events, []);
				});
			});
		}
	});

	await suite("watch (effect style)", async () => {
		await test("normal usage", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const dispose = capture(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					const value = signal.value;
					events.push(`s${value}`);
					teardown(() => {
						events.push(`e${value}`);
					});
				});
			});
			strictEqual(isTracking(), false);
			assertEvents(events, ["s1"]);
			signal.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["e1", "s2"]);
			signal.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["e2", "s3"]);
			dispose();
			assertEvents(events, ["e3"]);
			signal.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
		});

		await test("batch", () => {
			const events: unknown[] = [];
			const a = $("a");
			const b = $(1);
			leak(() => {
				watch(() => {
					events.push(`${a.value}${b.value}`);
				});
			});
			assertEvents(events, ["a1"]);
			a.value = "b";
			assertEvents(events, []);
			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["b2"]);
		});

		await test("access isolation (callback)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			leak(() => {
				watch(() => {
					events.push(`o${outer.value}`);
					watch(() => {
						events.push(`i${inner.value}`);
					});
				});
			});
			assertEvents(events, ["o1", "i1"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o2", "i1"]);
			inner.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["i2"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o3", "i2"]);
			inner.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["i3"]);
		});

		await test("access isolation (teardown)", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const inner = $(1);
			leak(() => {
				watch(() => {
					const value = inner.value;
					strictEqual(isTracking(), true);
					events.push(`s${value}`);
					teardown(() => {
						strictEqual(isTracking(), false);
						events.push(`e${value}`);
					});
				});
				watch(() => {
					strictEqual(isTracking(), true);
					events.push(`o${outer.value}`);
					inner.value = untrack(() => inner.value) + 1;
				});
			});
			assertEvents(events, ["s1", "o1"]);
			dispatch();
			assertEvents(events, ["e1", "s2"]);
			outer.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o2", "e2", "s3"]);
		});

		await test("re-entry tracking isolation", () => {
			const events: unknown[] = [];
			const signal = $obj();
			leak(() => {
				watch(() => {
					events.push("a");
					strictEqual(isTracking(), true);
					signal.access();
				});
				assertEvents(events, ["a"]);
				dispatch();
				assertEvents(events, []);
				watch(() => {
					strictEqual(isTracking(), true);
					untrack(() => {
						strictEqual(isTracking(), false);
						signal.notify();
						strictEqual(isTracking(), false);
					});
					strictEqual(isTracking(), true);
					assertEvents(events, []);
					dispatch();
					assertEvents(events, ["a"]);
				});
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);
			});
		});

		await test("expected infinite loop", () => {
			let count = 0;
			const signal = $(0);
			leak(() => {
				watch(() => {
					if (count < 5) {
						count++;
						signal.value++;
						dispatch();
					}
				});
			});
			strictEqual(count, 5);
		});

		await test("expected infinite loop, deferred dispatch", () => {
			let count = 0;
			const signal = $(0);
			leak(() => {
				watch(() => {
					if (count < 5) {
						count++;
						signal.value++;
					}
				});
			});
			strictEqual(count, 1);
			dispatch();
			strictEqual(count, 5);
		});

		await suite("error handling", async () => {
			await test("immediate, no access", () => {
				leak(() => {
					throws(() => {
						watch(() => {
							throw new Error("test");
						});
					}, withMsg("test"));
				});
			});

			await test("immediate, access", () => {
				const events: unknown[] = [];
				const signal = $(42);
				const dispose = capture(() => {
					watch(() => {
						events.push(`a${signal.value}`);
					});

					throws(() => {
						watch(() => {
							signal.access();
							throw new Error("test");
						});
					}, withMsg("test"));

					watch(() => {
						events.push(`b${signal.value}`);
					});

					assertEvents(events, ["a42", "b42"]);
				});

				signal.value = 77;
				causesRejection(dispatch, withMsg("test"));
				assertEvents(events, ["a77", "b77"]);

				signal.value = 11;
				causesRejection(dispatch, withMsg("test"));
				assertEvents(events, ["a11", "b11"]);

				dispose();
				signal.value = 123;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);
			});
		});
	});

	await test("watchUpdates", () => {
		const events: unknown[] = [];
		const signal = $("a");
		strictEqual(signal.active, false);
		const dispose = capture(() => {
			const first = watchUpdates(signal, value => {
				events.push(value);
			});
			strictEqual(signal.active, true);
			strictEqual(first, "a");
		});
		assertEvents(events, []);
		signal.value = "b";
		assertEvents(events, []);
		dispatch();
		strictEqual(signal.active, true);
		assertEvents(events, ["b"]);
		signal.value = "c";
		assertEvents(events, []);
		dispatch();
		strictEqual(signal.active, true);
		assertEvents(events, ["c"]);
		dispose();
		strictEqual(signal.active, false);
		signal.value = "d";
		assertEvents(events, []);
		dispatch();
		strictEqual(signal.active, false);
		assertEvents(events, []);
	});

	await suite("computed", async () => {
		await test("basic usage", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(1);
			const c = computed(() => {
				events.push("compute");
				return a.value + b.value;
			});

			strictEqual(c(), 1);
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);
			strictEqual(b.active, false);

			const dispose = capture(() => {
				watch(c, value => events.push("a", value));
				watch(c, value => events.push("b", value));
			});
			assertEvents(events, ["a", 1, "b", 1]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			a.value = 2;
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["compute", "a", 3, "b", 3]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			b.value = 3;
			assertEvents(events, []);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			dispatch();
			assertEvents(events, ["compute", "a", 5, "b", 5]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			a.value = 4;
			b.value = 5;
			assertEvents(events, []);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			dispatch();

			assertEvents(events, ["compute", "a", 9, "b", 9]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			dispose();
			strictEqual(a.active, false);
			strictEqual(b.active, false);
		});

		await test("nesting", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = computed(() => {
				events.push("computeB");
				return a.value + 1;
			});
			const c = computed(() => {
				events.push("computeC");
				return a.value + b() + 1;
			});
			strictEqual(a.active, false);

			const disposeC = capture(() => {
				watch(c, value => events.push("c", value));
			});

			const disposeB = capture(() => {
				watch(b, value => events.push("b", value));
			});

			assertEvents(events, ["computeC", "computeB", "c", 2, "b", 1]);
			strictEqual(b(), 1);
			strictEqual(c(), 2);
			assertEvents(events, []);
			strictEqual(a.active, true);

			a.value++;
			assertEvents(events, []);
			strictEqual(a.active, true);
			dispatch();
			assertEvents(events, ["computeC", "computeB", "c", 4, "b", 2]);
			strictEqual(b(), 2);
			strictEqual(c(), 4);
			assertEvents(events, []);
			strictEqual(a.active, true);

			disposeB();
			strictEqual(a.active, true);

			disposeC();
			strictEqual(a.active, false);
		});

		await test("inert usage", () => {
			const events: unknown[] = [];
			const a = $(0);
			let b = 1;
			const c = computed(() => {
				events.push("compute");
				return a.value + b;
			});
			assertEvents(events, []);
			strictEqual(a.active, false);

			strictEqual(c(), 1);
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);

			strictEqual(c(), 1);
			assertEvents(events, []);
			strictEqual(a.active, false);

			b = 2;
			strictEqual(c(), 1);
			assertEvents(events, []);
			strictEqual(a.active, false);

			a.value = 1;
			strictEqual(c(), 3);
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);

			dispatch();
		});

		await test("inert error handling", () => {
			const a = $(0);
			const b = computed(() => {
				if (a.value === 1) {
					throw new Error("test");
				}
				return a.value;
			});
			strictEqual(b(), 0);
			strictEqual(a.active, false);

			a.value++;
			throws(b, withMsg("test"));
			strictEqual(a.active, false);

			a.value++;
			strictEqual(b(), 2);
			strictEqual(a.active, false);
		});

		await test("inert rethrow", () => {
			const events: unknown[] = [];
			const a = $(1);
			const c = computed(() => {
				events.push("compute");
				if (a.value === 1) {
					throw new Error("test");
				}
				return a.value;
			});

			throws(c, withMsg("test"));
			assertEvents(events, ["compute"]);
			throws(c, withMsg("test"));
			assertEvents(events, ["compute"]);

			a.value = 2;
			strictEqual(c(), 2);
			assertEvents(events, ["compute"]);
		});

		await test("observer error handling", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = computed(() => {
				if (a.value === 1) {
					throw new Error("test");
				}
				return a.value;
			});
			strictEqual(a.active, false);

			const dispose = capture(() => {
				watch(a, value => {
					events.push("pre", value);
				});
				watch(b, value => {
					events.push("b", value);
				});
				watch(a, value => {
					events.push("post", value);
				})
			});
			assertEvents(events, ["pre", 0, "b", 0, "post", 0]);
			strictEqual(a.active, true);

			a.value++;
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["pre", 1, "post", 1]);
			strictEqual(a.value, 1);
			strictEqual(a.active, true);

			a.value++;
			assertEvents(events, []);
			strictEqual(a.active, true);
			dispatch();
			assertEvents(events, ["b", 2, "pre", 2, "post", 2]);
			strictEqual(b(), 2);
			strictEqual(a.active, true);

			a.value--;
			assertEvents(events, []);
			strictEqual(a.active, true);
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["pre", 1, "post", 1]);
			strictEqual(a.value, 1);
			strictEqual(a.active, true);
		});

		await test("observer error handling (multiple observers)", () => {
			const events: unknown[] = [];
			const a = $(0);
			const c = computed(() => {
				events.push("c");
				if (a.value === 1) {
					throw new Error("test");
				}
				return a.value;
			});

			const disposeX = capture(() => {
				watch(c, value => events.push(`x${value}`));
			});
			const disposeY = capture(() => {
				watch(c, value => events.push(`y${value}`));
			});
			assertEvents(events, ["c", "x0", "y0"]);

			a.value = 1;
			causesRejection(dispatch, withMsg("test"), 2);
			assertEvents(events, ["c", "c"]);
			strictEqual(a.active, true);

			a.value = 2;
			dispatch();
			assertEvents(events, ["c", "x2", "y2"]);
			strictEqual(a.active, true);

			disposeX();
			strictEqual(a.active, true);
			disposeY();
			strictEqual(a.active, false);
		});

		await test("lifecycle", () => {
			const a = computed(() => teardown(() => {}));
			throws(() => a(), withMsg("G5"));
			throws(() => a(), withMsg("G5"));
		});

		await test("lifecycle error handling", () => {
			const events: unknown[] = [];
			const dispose = capture(() => {
				const value = computed(() => teardown(() => {}));
				throws(value, withMsg("G5"));
				teardown(() => events.push("outer"));
			});
			dispose();
			assertEvents(events, ["outer"]);
		});

		await test("context", () => {
			const events: unknown[] = [];
			const ctx = new Context(42);

			const a = $(1);
			const b = ctx.provide(77, () => {
				return computed(() => {
					events.push("compute");
					return ctx.current + a.value;
				});
			});
			assertEvents(events, []);
			strictEqual(a.active, false);

			ctx.provide(13, () => {
				strictEqual(b(), 78);
			});
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);

			a.value++;
			assertEvents(events, []);
			strictEqual(a.active, false);
			dispatch();
			assertEvents(events, []);
			strictEqual(a.active, false);

			strictEqual(b(), 79);
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);

			dispatch();
		});

		await test("direct reentry", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b: () => number = computed(() => {
				events.push("compute");
				a.access();
				return b();
			});
			strictEqual(a.active, false);

			throws(b, withMsg("G6"));
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);

			leak(() => {
				throws(() => watch(b), withMsg("G6"));
			});
			assertEvents(events, ["compute"]);
			strictEqual(a.active, false);
		});

		await test("indirect reentry", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = computed<void>(() => {
				events.push("b");
				a.access();
				return c();
			});
			const c = computed(() => {
				events.push("c");
				return b();
			});
			strictEqual(a.active, false);

			throws(b, withMsg("G6"));
			assertEvents(events, ["b", "c"]);
			strictEqual(a.active, false);

			throws(c, withMsg("G6"));
			assertEvents(events, ["c", "b"]);
			strictEqual(a.active, false);
		});

		for (const postUpdate of [false, true]) {
			await test(`immediate dispatch (${postUpdate ? "post" : "pre"} update)`, () => {
				const events: unknown[] = [];
				const a = $(0);
				const b = $(0);
				const c = computed(() => {
					events.push("c", `a${untrack(a)}`, `b${untrack(b)}`);
					const bValue = b.value;
					if (bValue === 1) {
						a.value = untrack(a) + 1;
						dispatch();
					}
					return postUpdate ? b.value : bValue;
				});
				assertEvents(events, []);
				strictEqual(a.active, false);
				strictEqual(b.active, false);

				const disposeD = capture(() => {
					watch(() => {
						events.push("d", `a${untrack(a)}`, `b${untrack(b)}`);
						if (a.value === 1) {
							b.value = untrack(b) + 1;
							dispatch();
						}
					});
				});
				assertEvents(events, ["d", "a0", "b0"]);
				strictEqual(a.active, true);
				strictEqual(b.active, false);

				const disposeC = capture(() => {
					watch(c, value => {
						events.push(`v${value}`);
					});
				});
				assertEvents(events, ["c", "a0", "b0", "v0"]);
				strictEqual(a.active, true);
				strictEqual(b.active, true);

				strictEqual(c(), 0);
				strictEqual(a.active, true);
				strictEqual(b.active, true);
				assertEvents(events, []);

				b.value++;
				causesRejection(dispatch, withMsg("G6"));
				assertEvents(events, ["c", "a0", "b1", "d", "a1", "b1", "c", "a1", "b2", "v2"]);
				strictEqual(a.active, true);
				strictEqual(b.active, true);

				strictEqual(b.value, 2);
				strictEqual(c(), 2);
				assertEvents(events, []);
				strictEqual(a.active, true);
				strictEqual(b.active, true);

				strictEqual(c(), 2);
				assertEvents(events, []);
				strictEqual(a.active, true);
				strictEqual(b.active, true);

				disposeD();
				strictEqual(a.active, false);
				strictEqual(b.active, true);

				disposeC();
				strictEqual(a.active, false);
				strictEqual(b.active, false);
			});
		}

		await test("swap dependencies", () => {
			const events: unknown[] = [];
			const a = $(false);
			const b = $(1);
			const c = $(7);
			const d = computed(() => a.value ? c.value : b.value);

			const dispose = capture(() => {
				watch(d, value => events.push(value));
			});

			assertEvents(events, [1]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			strictEqual(c.active, false);

			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [2]);

			a.value = true;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [7]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			strictEqual(c.active, true);

			b.value++;
			assertEvents(events, []);
			dispatch();
			strictEqual(b.active, true);
			assertEvents(events, []);

			a.value = false;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [3]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);
			strictEqual(c.active, true);

			dispose();
			strictEqual(a.active, false);
			strictEqual(b.active, false);
			strictEqual(c.active, false);

			dispatch();
			strictEqual(a.active, false);
			strictEqual(b.active, false);
			strictEqual(c.active, false);

			assertEvents(events, []);
		});

		await test("duplicate access", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(10);
			const c = computed(() => {
				events.push("compute");
				return a.value ? b.value + a.value + a.value : b.value + b.value;
			});

			const dispose = capture(() => {
				watch(c, value => events.push(value));
			});
			assertEvents(events, ["compute", 12]);

			a.value = 2;
			dispatch();
			assertEvents(events, ["compute", 14]);

			a.value = 0;
			dispatch();
			assertEvents(events, ["compute", 20]);

			b.value = 8;
			dispatch();
			assertEvents(events, ["compute", 16]);

			a.value = 3;
			dispatch();
			assertEvents(events, ["compute", 14]);

			dispose();
			dispatch();
			strictEqual(a.active, false);
			strictEqual(b.active, false);
		});

		await test("nested computed drop", () => {
			const events: unknown[] = [];
			const a = $(true);
			const b = $(1);
			const inner = computed(() => {
				events.push("inner");
				return b.value + 1;
			});
			const outer = computed(() => {
				events.push("outer");
				return a.value ? inner() : 0;
			});

			const dispose = capture(() => {
				watch(outer, value => events.push(value));
			});
			assertEvents(events, ["outer", "inner", 2]);
			strictEqual(b.active, true);

			a.value = false;
			dispatch();
			assertEvents(events, ["outer", 0]);
			strictEqual(b.active, true);

			b.value = 3;
			dispatch();
			assertEvents(events, []);
			strictEqual(b.active, true);

			a.value = true;
			dispatch();
			assertEvents(events, ["outer", "inner", 4]);
			strictEqual(b.active, true);

			b.value = 5;
			dispatch();
			assertEvents(events, ["inner", "outer", 6]);

			dispose();
			dispatch();
			strictEqual(b.active, false);
		});

		await test("batch behavior", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(2);
			const c = computed(() => {
				events.push("c");
				return a.value + 1;
			});
			const d = computed(() => {
				events.push("d");
				return b.value + c() + 1;
			});
			assertEvents(events, []);
			strictEqual(a.active, false);
			strictEqual(b.active, false);

			const dispose = capture(() => {
				watch(d, value => events.push(`d${value}`));
				assertEvents(events, ["d", "c", "d5"]);
				watch(c, value => events.push(`c${value}`));
				assertEvents(events, ["c2"]);
			});
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			a.value = 3;
			b.value = 4;
			assertEvents(events, []);
			dispatch();

			assertEvents(events, ["d", "c", "d9", "c4"]);
			strictEqual(a.active, true);
			strictEqual(b.active, true);

			dispose();
			strictEqual(a.active, false);
			strictEqual(b.active, false);

			dispatch();
			strictEqual(a.active, false);
			strictEqual(b.active, false);

			assertEvents(events, []);
		});

		await test("watch", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const versioned = $obj();
			strictEqual(signal.active, false);
			strictEqual(isTracking(), false);

			const inner = computed(() => {
				strictEqual(isTracking(), true);
				events.push("e");
				versioned.access();
				return signal.value;
			});

			leak(() => watch(inner, value => {
				strictEqual(isTracking(), false);
				events.push(value);
			}));
			strictEqual(signal.active, true);

			assertEvents(events, ["e", 1]);
			signal.value = 2;
			dispatch();
			strictEqual(signal.active, true);
			assertEvents(events, ["e", 2]);
			versioned.notify();
			dispatch();
			strictEqual(signal.active, true);
			assertEvents(events, ["e"]);
		});

		await test("unchanged notify", () => {
			const events: unknown[] = [];
			const a = $(1);
			const c = computed(() => {
				events.push("compute");
				return a.value + 1;
			});

			leak(() => watch(c, value => events.push(value)));
			assertEvents(events, ["compute", 2]);

			a.notify();
			dispatch();
			assertEvents(events, []);
			strictEqual(c(), 2);
			assertEvents(events, []);

			a.value = 2;
			dispatch();
			assertEvents(events, ["compute", 3]);
			strictEqual(c(), 3);
			assertEvents(events, []);
		});

		await test("trigger before computed observer", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);

			const c = leak(() => computed(() => {
				events.push("c");
				return signal.value + 1;
			}));
			leak(() => watch(c, () => events.push("cw")));
			assertEvents(events, ["c", "cw"]);

			signal.value = 2;
			dispatch();
			assertEvents(events, ["t", "c", "cw"]);
		});

		await test("trigger after computed observer", () => {
			const events: unknown[] = [];
			const signal = $(1);

			const c = leak(() => computed(() => {
				events.push("c");
				return signal.value + 1;
			}));
			leak(() => watch(c, () => events.push("cw")));
			assertEvents(events, ["c", "cw"]);

			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);

			signal.value = 2;
			dispatch();
			assertEvents(events, ["t", "c", "cw"]);
		});

		await test("trigger before computed observer (multi signal)", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(a), 1);

			const c = leak(() => computed(() => {
				events.push("c");
				return a.value + b.value;
			}));
			leak(() => watch(c, () => events.push("cw")));
			assertEvents(events, ["c", "cw"]);

			b.value++;
			a.value++;
			dispatch();
			assertEvents(events, ["t", "c", "cw"]);
		});

		await test("trigger after computed observer (multi signal)", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(1);

			const c = leak(() => computed(() => {
				events.push("c");
				return a.value + b.value;
			}));
			leak(() => watch(c, () => events.push("cw")));
			assertEvents(events, ["c", "cw"]);

			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(a), 1);

			b.value++;
			a.value++;
			dispatch();
			assertEvents(events, ["t", "c", "cw"]);
		});

		await test("dispose", () => {
			const signal = $(1);

			let fn!: () => number;
			const dispose = capture(() => {
				fn = computed(signal);
				strictEqual(signal.active, false);
			});
			strictEqual(fn(), 1);
			signal.value = 2;
			dispatch();
			strictEqual(signal.active, false);
			strictEqual(fn(), 2);

			dispose();
			strictEqual(signal.active, false);
			signal.value = 3;

			dispatch();
			strictEqual(signal.active, false);
			strictEqual(fn(), 3);
		});

		await test("dispose before dispatch", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = computed(() => {
				events.push("c");
				return a.value + 1;
			});

			const dispose = capture(() => {
				watch(b, value => events.push(value));
			});
			assertEvents(events, ["c", 2]);

			a.value = 2;
			dispose();
			strictEqual(a.active, false);
			dispatch();
			assertEvents(events, []);
		});

		await test("reobserve", () => {
			const events: unknown[] = [];
			const a = $(1);
			const c = computed(() => {
				events.push("compute");
				return a.value + 1;
			});

			const disposeA = capture(() => {
				watch(c, value => events.push(`a${value}`));
			});
			assertEvents(events, ["compute", "a2"]);

			a.value = 2;
			dispatch();
			assertEvents(events, ["compute", "a3"]);

			disposeA();
			strictEqual(a.active, false);

			a.value = 4;
			strictEqual(c(), 5);
			assertEvents(events, ["compute"]);

			const disposeB = capture(() => {
				watch(c, value => events.push(`b${value}`));
			});
			assertEvents(events, ["b5"]);
			strictEqual(a.active, true);

			a.value = 6;
			dispatch();
			assertEvents(events, ["compute", "b7"]);

			disposeB();
			strictEqual(a.active, false);
		});

		await test("mixed observables in same observer", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const fn = leak(() => computed(() => signal.value * 2));
			leak(() => watch(() => [signal.value, fn()], value => {
				events.push(value);
			}));
			assertEvents(events, [[1, 2]]);
			signal.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [[2, 4]]);
		});

		await test("mixed observable in distinct observers", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const fn = leak(() => computed(() => signal.value * 2));
			leak(() => watch(() => signal.value, value => {
				events.push(["signal", value]);
			}));
			leak(() => watch(fn, value => {
				events.push(["memo", value]);
			}));
			assertEvents(events, [["signal", 1], ["memo", 2]]);
			signal.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events.toSorted(), [["memo", 4], ["signal", 2]]);
		});

		await test("nested", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const inner = leak(() => computed(() => {
				events.push("i");
				return signal.value * 2;
			}));
			const outer = leak(() => computed(() => {
				events.push("o");
				return signal.value + inner();
			}));

			leak(() => watch(outer, value => {
				events.push(value);
			}));

			assertEvents(events, ["o", "i", 3]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "i", 6]);

			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["o", "i", 9]);
		});

		await test("error handling", () => {
			const events: unknown[] = [];
			const signal = $(42);

			const fn = leak(() => computed(() => {
				if (signal.value === 77) {
					throw new Error("test");
				}
				return signal.value + 1;
			}));

			leak(() => {
				watch(fn, value => {
					events.push(value);
				});
			});
			assertEvents(events, [43]);
			strictEqual(fn(), 43);

			signal.value = 77;
			causesRejection(dispatch, withMsg("test"));
			throws(fn, withMsg("test"));
			assertEvents(events, []);

			signal.value = 123;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [124]);
			strictEqual(fn(), 124);
		});

		await test("nested error handling", () => {
			const events: unknown[] = [];
			const signal = $(42);
			const inner = computed(() => {
				events.push("i");
				if (signal.value === 77) {
					throw new Error("test");
				}
				return signal.value * 2;
			});
			const outer = computed(() => {
				events.push("o");
				return inner() + 1;
			});

			strictEqual(signal.active, false);
			const dispose = capture(() => {
				watch(outer, value => {
					events.push(value);
				});
			});
			assertEvents(events, ["o", "i", 85]);
			strictEqual(signal.active, true);

			signal.value = 77;
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["i"]);
			strictEqual(signal.active, true);

			throws(outer, withMsg("test"));
			assertEvents(events, ["i"]);
			strictEqual(signal.active, true);

			signal.value = 50;
			dispatch();
			assertEvents(events, ["i", "o", 101]);
			strictEqual(outer(), 101);
			strictEqual(signal.active, true);
			dispose();
		});

		await test("many observables, many observers", () => {
			const events: unknown[] = [];

			const a = $(0);
			const b = $(1);

			const c = computed(() => a.value + b.value);
			const d = computed(() => a.value + c() * 2);

			leak(() => {
				watch(() => a.value + b.value, value => {
					events.push(`ab:${value}`);
				});
				watch(c, value => {
					events.push(`c:${value}`);
				});
				watch(d, value => {
					events.push(`d:${value}`);
				});
			});
			assertEvents(events, ["ab:1", "c:1", "d:2"]);

			a.value = 1;
			b.value = 2;
			assertEvents(events, []);
			strictEqual(c(), 3);
			strictEqual(d(), 7);
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["ab:3", "c:3", "d:7"]);
			strictEqual(c(), 3);
			strictEqual(d(), 7);

			a.value = 2;
			b.value = 1;
			dispatch();
			assertEvents(events, ["d:8", "ab:3"]);
			strictEqual(c(), 3);
			strictEqual(d(), 8);
		});

		await test("dependency fast path", () => {
			const events: unknown[] = [];
			const inputs = [0, 1, 2].map(index => $(index, eq((prev, next) => {
				events.push(`eq${index}`);
				return Object.is(prev, next);
			})));

			const output = computed(() => {
				let sum = 0;
				for (const input of inputs) {
					sum += input.value;
				}
				return sum;
			});

			const dispose = capture(() => {
				for (let i = 0; i < 3; i++) {
					watch(output, () => {});
				}
			});
			assertEvents(events, []);

			for (let i = 0; i < inputs.length; i++) {
				output();
				dispatch();
				assertEvents(events, []);

				inputs[i].inert++;
				inputs[i].notify();
				assertEvents(events, []);

				dispatch();
				assertEvents(events, ["eq0", "eq1", "eq2"].slice(0, i + 1));
			}

			output();
			dispatch();
			assertEvents(events, []);

			dispose();
			output();
			assertEvents(events, ["eq0", "eq1", "eq2"]);
		});

		await test("custom eq", () => {
			const events: unknown[] = [];
			const signal = $<string | number>(1);
			const fn = leak(() => computed(signal, eq((prev, next) => prev == next)));

			leak(() => watch(fn, value => {
				events.push(value);
			}));
			assertEvents(events, [1]);

			signal.value = "2";
			dispatch();
			assertEvents(events, ["2"]);

			signal.value = 2;
			dispatch();
			assertEvents(events, []);

			signal.value = 3;
			dispatch();
			assertEvents(events, [3]);
		});
	});

	await suite("tracking", async () => {
		await test("inert", () => {
			strictEqual(isTracking(), false);
			untrack(() => {
				strictEqual(isTracking(), false);
			});
		});

		await test("untrack error handling", () => {
			const signal = $(0);
			leak(() => watch(() => {
				throws(() => untrack(() => {
					throw new Error("test");
				}), withMsg("test"));
				strictEqual(isTracking(), true);
				return signal.value;
			}));
		});

		await test("watch", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(0);
			leak(() => watch(() => {
				strictEqual(isTracking(), true);
				const result = a.value + untrack(() => {
					strictEqual(isTracking(), false);
					return b.value;
				});
				strictEqual(isTracking(), true);
				return result;
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [0]);
			a.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [1]);
			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
			a.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [3]);
		});
	});

	await suite("schedule & dispatch", async () => {
		await test("microtask dispatch", async () => {
			const events: unknown[] = [];
			schedule(() => {
				events.push("a");
				schedule(() => {
					events.push("c");
				});
			});
			schedule(() => {
				events.push("b");
			});
			assertEvents(events, []);
			await Promise.resolve();
			assertEvents(events, ["a", "b", "c"]);
		});

		await test("manual dispatch", async () => {
			const events: unknown[] = [];
			schedule(() => {
				events.push("a");
				schedule(() => {
					events.push("c");
				});
			});
			schedule(() => {
				events.push("b");
			});
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["a", "b", "c"]);
			dispatch();
			assertEvents(events, []);
			await Promise.resolve();
			assertEvents(events, []);
			schedule(() => {
				events.push("d");
			});
			await Promise.resolve();
			assertEvents(events, ["d"]);
		});

		await test("error handling", async () => {
			const events: unknown[] = [];
			schedule(() => {
				events.push("a");
				throw new Error("test");
			});
			schedule(() => {
				events.push("b");
			});
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["a", "b"]);
			schedule(() => {
				events.push("c");
			});
			await Promise.resolve();
			assertEvents(events, ["c"]);
		});
	});

	await suite("batching", async () => {
		await test("usage", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(1);
			leak(() => watch(() => {
				strictEqual(isTracking(), true);
				return a.value + b.value;
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [1]);

			a.value++;
			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [3]);

			a.value++;
			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [5]);

			a.value++;
			b.value++;
			a.value++;
			b.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [9]);

			a.value++;
			a.value++;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, [11]);
		});

		await test("dispose before dispatch (watch)", () => {
			const events: unknown[] = [];
			const signal = $(42);
			const dispose = capture(() => watch(signal, value => {
				events.push("a", value);
			}));
			leak(() => watch(signal, value => {
				events.push("b", value);
			}));
			assertEvents(events, ["a", 42, "b", 42]);
			signal.value = 77;
			dispose();
			dispatch();
			assertEvents(events, ["b", 77]);
		});

		await test("dispose before dispatch (effect)", () => {
			const events: unknown[] = [];
			const signal = $(42);
			const dispose = capture(() => watch(() => {
				events.push("a", signal.value);
			}));
			leak(() => watch(() => {
				events.push("b", signal.value);
			}));
			assertEvents(events, ["a", 42, "b", 42]);
			signal.value = 77;
			dispose();
			dispatch();
			assertEvents(events, ["b", 77]);
		});

		await test("dispatch error handling", () => {
			const events: unknown[] = [];
			const a = $(0);
			const b = $(0);

			leak(() => watchUpdates(a, value => {
				events.push("a", value);
				throw new Error("test");
			}));

			leak(() => watchUpdates(b, value => {
				events.push("b", value);
			}));

			assertEvents(events, []);
			a.value++;
			b.value++;
			events.push("end1");
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["end1", "a", 1, "b", 1]);

			a.value++;
			b.value++;
			events.push("end2");
			causesRejection(dispatch, withMsg("test"));
			assertEvents(events, ["end2", "a", 2, "b", 2]);
		});
	});

	await test("map", () => {
		strictEqual(map(42, String), "42");

		const a = map(() => 42, String);
		strictEqual(typeof a, "function");
		strictEqual((a as () => string)(), "42");

		const b = map($(42), String);
		strictEqual(typeof b, "function");
		strictEqual((b as () => string)(), "42");
	});

	await suite("trigger", async () => {
		await test("usage & lifecycle", () => {
			const events: unknown[] = [];
			const signalA = $(42);
			const signalB = $(1);

			let pipe!: TriggerPipe;
			const dispose = capture(() => {
				pipe = trigger(() => {
					events.push("trigger");
				});
			});

			strictEqual(signalA.active, false);
			strictEqual(pipe(() => {
				events.push("pipe");
				strictEqual(isTracking(), true);
				return signalA.value;
			}), 42);
			strictEqual(signalA.active, true);
			assertEvents(events, ["pipe"]);

			signalA.value = 13;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["trigger"]);
			strictEqual(signalA.active, false);

			signalA.value = 77;
			assertEvents(events, []);
			strictEqual(signalA.active, false);
			dispatch();
			assertEvents(events, []);
			strictEqual(signalA.active, false);

			strictEqual(pipe(() => signalA.value), 77);
			strictEqual(signalA.active, true);

			strictEqual(pipe(() => signalB.value), 1);
			strictEqual(signalA.active, false);
			strictEqual(signalB.active, true);

			signalA.value = 123;
			assertEvents(events, []);
			signalB.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["trigger"]);

			strictEqual(pipe(() => signalB.value), 2);
			strictEqual(signalB.active, true);

			dispose();
			strictEqual(signalB.active, false);

			signalB.value = 3;
			assertEvents(events, []);
			strictEqual(signalB.active, false);

			dispatch();
			assertEvents(events, []);
			strictEqual(signalB.active, false);

			strictEqual(pipe(() => signalB.value), 3);
			strictEqual(signalB.active, false);

			signalB.value = 4;
			dispatch();
			assertEvents(events, []);
		});

		await test("dispose in expression", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(2);
			let pipe!: TriggerPipe;
			const dispose = capture(() => {
				pipe = trigger(() => events.push("trigger"));
			});
			strictEqual(pipe(() => {
				const aValue = a.value;
				dispose();
				return b.value + aValue;
			}), 3);
			strictEqual(a.active, false);
			strictEqual(b.active, false);
			a.value++;
			b.value++;
			dispatch();
			assertEvents(events, []);
		});

		await test("distinct update order, pre+post", () => {
			const events: unknown[] = [];
			const signal = $(1);
			leak(() => watch(signal, () => events.push("a")));
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);
			leak(() => watch(signal, () => events.push("b")));
			assertEvents(events, ["a", "b"]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", "a", "b"]);
			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["a", "b"]);
		});

		await test("distinct update order, pre", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);
			leak(() => watch(signal, () => events.push("a")));
			leak(() => watch(signal, () => events.push("b")));
			assertEvents(events, ["a", "b"]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", "a", "b"]);
			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["a", "b"]);
		});

		await test("distinct update order, post", () => {
			const events: unknown[] = [];
			const signal = $(1);
			leak(() => watch(signal, () => events.push("a")));
			leak(() => watch(signal, () => events.push("b")));
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);
			assertEvents(events, ["a", "b"]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", "b", "a"]);
			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["b", "a"]);
		});

		await test("nested update order", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipeA = leak(() => trigger(() => events.push("a")));
			const pipeB = leak(() => trigger(() => events.push("b")));
			leak(() => watch(() => {
				return pipeA(() => {
					return pipeB(() => {
						return signal.value;
					});
				});
			}, value => {
				events.push("update", value);
			}));
			assertEvents(events, ["update", 1]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["b", "a", "update", 2]);
			signal.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["b", "a", "update", 3]);
		});

		await test("implicit update disposal", () => {
			const events: unknown[] = [];
			const signalA = $(1);
			const signalB = $(2);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(() => signalA.value + signalB.value), 3);
			assertEvents(events, []);

			signalA.value = 3;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t"]);
			signalB.value = 4;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);

			strictEqual(pipe(() => signalB.value + signalA.value), 7);
			signalA.value = 5;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t"]);
			signalB.value = 6;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
			signalA.value = 7;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);

			strictEqual(pipe(signalA), 7);
			pipe();
			signalA.value = 8;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
		});

		await test("batch", () => {
			const events: unknown[] = [];
			const signalA = $(1);
			const signalB = $(2);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(() => signalA.value + signalB.value), 3);
			assertEvents(events, []);

			signalA.value = 3;
			assertEvents(events, []);
			dispatch();

			assertEvents(events, ["t"]);
			signalB.value = 4;
			assertEvents(events, []);

			strictEqual(pipe(() => signalA.value + signalB.value), 7);
			signalA.value = 5;
			signalB.value = 6;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t"]);

			signalA.value = 7;
			signalB.value = 8;
			dispatch();
			assertEvents(events, []);
		});

		await test("same values & unchanged notify", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);

			signal.notify();
			signal.value = 1;
			dispatch();
			assertEvents(events, []);

			signal.value = 2;
			dispatch();
			assertEvents(events, ["t"]);
		});

		await test("revert before dispatch", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(signal), 1);

			signal.value = 2;
			signal.value = 1;
			dispatch();
			assertEvents(events, []);

			signal.value = 3;
			dispatch();
			assertEvents(events, ["t"]);
		});

		await test("computed result equality", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const parity = computed(() => signal.value % 2);
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(parity), 1);

			signal.value = 3;
			dispatch();
			assertEvents(events, []);

			signal.value = 2;
			dispatch();
			assertEvents(events, ["t"]);
		});

		await test("nested computed", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("trigger")));
			const value = computed(() => pipe(() => signal.value) * 2);
			leak(() => watch(value, next => events.push(next)));
			assertEvents(events, [2]);
			signal.value = 2;
			dispatch();
			assertEvents(events, ["trigger", 4]);
		});

		await test("nested + batch", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			leak(() => watch(() => {
				return pipe(() => {
					return signal.value;
				});
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [1]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", 2]);
			signal.value = 3;
			signal.value = 4;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", 4]);
		});

		await test("nested + batch, early access", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => events.push("t")));
			leak(() => watch(() => {
				const value = signal.value;
				strictEqual(pipe(() => signal.value), value);
				return value;
			}, value => {
				events.push(value);
			}));
			assertEvents(events, [1]);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", 2]);
			signal.value = 3;
			signal.value = 4;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t", 4]);
		});

		await test("expression error handling (inert)", () => {
			const signal = $(0);
			const pipe = leak(() => trigger(() => {}));
			leak(() => watch(() => {
				throws(() => pipe(() => {
					strictEqual(isTracking(), true);
					throw new Error("test");
				}), withMsg("test"));
				strictEqual(isTracking(), true);
				return signal.value;
			}));
		});

		await test("expression error handling (access)", () => {
			const events: unknown[] = [];
			const signal = $(0);
			const pipe = leak(() => trigger(() => events.push("trigger")));
			throws(() => pipe(() => {
				signal.access();
				throw new Error("test");
			}), withMsg("test"));
			signal.value++;
			dispatch();
			assertEvents(events, ["trigger"]);
		});

		await test("external untrack", () => {
			const events: unknown[] = [];
			const signal = $obj();
			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				events.push("trigger");
			}));
			leak(() => {
				watch(() => {
					strictEqual(isTracking(), true);
					untrack(() => {
						strictEqual(isTracking(), false);
						pipe(() => {
							strictEqual(isTracking(), true);
							events.push("access");
							signal.access();
							strictEqual(isTracking(), true);
						});
						strictEqual(isTracking(), false);
					});
					strictEqual(isTracking(), true);
				});
			});
			assertEvents(events, ["access"]);
			signal.notify();
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["trigger"]);
		});

		await test("internal untrack", () => {
			const events: unknown[] = [];
			const signal = $obj();
			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				events.push("trigger");
			}));
			leak(() => {
				watch(() => {
					pipe(() => {
						strictEqual(isTracking(), true);
						untrack(() => {
							events.push("access");
							signal.access();
						});
						strictEqual(isTracking(), true);
					});
				});
			});
			assertEvents(events, ["access"]);
			signal.notify();
			dispatch();
			assertEvents(events, []);
		});

		await test("callback tracking stack isolation", () => {
			const events: unknown[] = [];
			const outer = $(1);
			const outerPipe = leak(() => trigger(() => {
				events.push("outer");

				const inner = $(1);
				const innerPipe = leak(() => trigger(() => {
					events.push("inner");
				}));

				innerPipe(inner);
				inner.value = 2;
				dispatch();
			}));

			outerPipe(outer);
			untrack(() => {
				outer.value = 2;
				dispatch();
			});
			assertEvents(events, ["outer", "inner"]);
		});

		await test("callback side effect, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				const value = signal.value;
				events.push(`t:${value}`);
				if (value === 2) {
					signal.value++;
				}
			}));
			strictEqual(pipe(signal), 1);
			assertEvents(events, []);
			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["t:2"]);
		});

		await test("callback side effect, dispatch reentry", () => {
			const events: unknown[] = [];
			const s = $(1);
			const t = $(1);
			leak(() => watch(t, () => events.push("b")));
			const pipe = leak(() => trigger(() => events.push("t")));
			strictEqual(pipe(t), 1);
			leak(() => watch(s, value => {
				if (value === 2) {
					events.push("a");
					t.value++;
					dispatch();
				}
			}));
			assertEvents(events, ["b"]);
			s.value = 2;
			dispatch();
			assertEvents(events, ["a", "t", "b"]);
		});

		await test("callback side effect, watch reentry", () => {
			const events: unknown[] = [];
			const s = $(1);
			const pipe = leak(() => trigger(() => {
				events.push("t");
				s.value++;
				dispatch();
			}));
			leak(() => watch(s, value => {
				events.push(`w${value}`);
				strictEqual(pipe(() => s.value), value);
			}));
			assertEvents(events, ["w1"]);
			s.value = 2;
			dispatch();
			assertEvents(events, ["t", "w3"]);
		});

		await test("callback re-entry", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				const value = signal.value;
				events.push(`t:${value}`);
				if (value < 4) {
					strictEqual(pipe(signal), value);
					signal.value++;
					dispatch();
				}
				events.push(`e:${value}`);
			}));
			strictEqual(pipe(signal), 1);
			assertEvents(events, []);
			signal.value = 2;
			dispatch();
			assertEvents(events, ["t:2", "t:3", "t:4", "e:4", "e:3", "e:2"]);
		});

		await test("callback re-entry, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $(1);
			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				const value = signal.value;
				events.push(`t:${value}`);
				if (value < 4) {
					strictEqual(pipe(signal), value);
					signal.value++;
				}
				events.push(`e:${value}`);
			}));
			strictEqual(pipe(signal), 1);
			assertEvents(events, []);
			signal.value = 2;
			dispatch();
			assertEvents(events, ["t:2", "e:2", "t:3", "e:3", "t:4", "e:4"]);
		});

		await test("self nesting", () => {
			const events: unknown[] = [];
			const a = $(1);
			const b = $(2);

			const pipe = leak(() => trigger(() => {
				strictEqual(isTracking(), false);
				events.push(`${a.value}:${b.value}`);
			}));

			strictEqual(pipe(() => {
				strictEqual(a.value, 1);
				strictEqual(b.value, 2);
				assertEvents(events, []);

				strictEqual(pipe(() => {
					b.access();
					return "a";
				}), "a");
				a.value = 3;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);
				b.value = 4;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, ["3:4"]);

				a.access();
				b.value = 5;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);
				a.value = 6;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, ["6:5"]);

				strictEqual(pipe(() => "b"), "b");
				a.value = 7;
				b.value = 8;
				assertEvents(events, []);
				dispatch();
				assertEvents(events, []);

				strictEqual(pipe(() => {
					a.access();
					return "c";
				}), "c");
				return 42;
			}), 42);

			assertEvents(events, []);
			b.value = 9;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, []);
			a.value = 10;
			assertEvents(events, []);
			dispatch();
			assertEvents(events, ["10:9"]);
		});
	});
});
