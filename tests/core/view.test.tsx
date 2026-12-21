import { notStrictEqual, strictEqual, throws } from "node:assert";
import test, { suite } from "node:test";
import { $, $obj, Attach, capture, Component, computed, dispatch, ENV, For, Index, leak, mount, movable, Nest, render, Show, teardown, View } from "rvx";
import { assertViewState } from "rvx/test";
import { assertEvents, boundaryEvents, causesRejection, computeMapArrayDiffEvents, lifecycleEvent, TestView, testView, text, viewText, withMsg } from "../common.js";

await suite("view", async () => {
	await test("init incomplete", () => {
		throws(() => new View(() => {}), withMsg("G1"));
		throws(() => new View(setBoundary => {
			setBoundary(ENV.current.document.createTextNode("test"), undefined);
		}), withMsg("G1"));
		throws(() => new View(setBoundary => {
			setBoundary(undefined, ENV.current.document.createTextNode("test"));
		}), withMsg("G1"));
	});

	await test("init single node", () => {
		const view = new View((setBoundary, self) => {
			const node = <div>test</div> as HTMLElement;
			throws(() => assertViewState(self));
			setBoundary(node, node);
			assertViewState(self);
		});

		strictEqual(view.parent, undefined);
		strictEqual(view.first, view.last);
		strictEqual(text(view.first), "test");
	});

	await test("init different nodes", () => {
		const { view } = testView();
		strictEqual(view.parent instanceof ENV.current.DocumentFragment, true);
		strictEqual(text(view.first), "f");
		strictEqual(text(view.last), "l");
	});

	await test("boundary owner", () => {
		const events: unknown[] = [];
		const view = testView();

		const unset = capture(() => {
			view.view.setBoundaryOwner(boundaryEvents(events));
		});
		assertEvents(events, []);

		const a = view.nextFirst();
		strictEqual(view.view.first, a);
		assertEvents(events, ["f0l"]);

		const b = view.nextLast();
		strictEqual(view.view.last, b);
		assertEvents(events, ["f0l1"]);

		throws(() => view.view.setBoundaryOwner(() => {}), withMsg("G2"));
		unset();
		leak(() => view.view.setBoundaryOwner(() => {}));

		const c = view.nextFirst();
		strictEqual(view.view.first, c);
		const d = view.nextLast();
		strictEqual(view.view.last, d);
		assertEvents(events, []);
	});

	await suite("move, append", async () => {
		await test("single node", () => {
			const view = render(<div>a</div>);
			const parent = <div>p</div> as HTMLElement;
			view.move(parent);
			strictEqual(parent.textContent, "pa");
			strictEqual(view.parent, parent);
			assertViewState(view);
		});

		await test("multiple nodes", () => {
			const view = render([
				<div>a</div>,
				<div>b</div>,
				<div>c</div>
			]);
			notStrictEqual(view.first, view.last);
			const parent = <div>p</div> as HTMLElement;
			view.move(parent);
			strictEqual(parent.textContent, "pabc");
			strictEqual(view.parent, parent);
			assertViewState(view);
		});

		await test("same position", () => {
			const inner = render([
				<div>a</div>,
				<div>b</div>,
				<div>c</div>,
			]);
			const outer = leak(() => render([
				"0",
				inner,
			]));
			strictEqual(viewText(outer), "0abc");
			inner.move(outer.parent!);
			strictEqual(viewText(outer), "0abc");
			assertViewState(inner);
			assertViewState(outer);
		});
	});

	await suite("move, before", async () => {
		await test("single node", () => {
			const view = render(<div>c</div>);
			const parent = <div>{["a", "b"]}</div> as HTMLElement;
			view.move(parent, parent.lastChild);
			strictEqual(parent.textContent, "acb");
			strictEqual(view.parent, parent);
			assertViewState(view);
		});

		await test("multiple nodes", () => {
			const view = render([
				<div>c</div>,
				<div>d</div>,
				<div>e</div>
			]);
			notStrictEqual(view.first, view.last);
			const parent = <div>{["a", "b"]}</div> as HTMLElement;
			view.move(parent, parent.lastChild);
			strictEqual(parent.textContent, "acdeb");
			strictEqual(view.parent, parent);
			assertViewState(view);
		});

		await test("same position", () => {
			const inner = render([
				<div>a</div>,
				<div>b</div>,
				<div>c</div>,
			]);
			const ref = <div>r</div> as HTMLElement;
			const outer = render([
				"0",
				inner,
				ref,
				"1",
			]);
			strictEqual(viewText(outer), "0abcr1");
			inner.move(outer.parent!, ref);
			strictEqual(viewText(outer), "0abcr1");
			assertViewState(inner);
			assertViewState(outer);
		});
	});

	await suite("detach", async () => {
		await test("single node", () => {
			let node!: Node;
			let parent!: Node;
			const view = new View((setBoundary, self) => {
				node = <div>test</div> as HTMLElement;
				parent = <div>{node}</div> as HTMLElement;
				setBoundary(node, node);
				assertViewState(self);
			});
			strictEqual(node.parentNode, parent);
			view.detach();
			assertViewState(view);
			strictEqual(node.parentNode, null);
		});

		await test("detach multiple nodes", () => {
			const { view } = testView();
			const parent = view.parent;
			view.detach();
			assertViewState(view);
			strictEqual(view.first.parentNode instanceof ENV.current.DocumentFragment, true);
			strictEqual(view.first.parentNode, view.last.parentNode);
			notStrictEqual(view.first.parentNode, parent);
		});
	});

	await test("mount", async () => {
		const root = <div /> as HTMLElement;
		strictEqual(text(root), "");
		let view!: View;
		const signal = $(1);
		const dispose = capture(() => {
			view = mount(root, () => `test${signal.value}`);
			assertViewState(view);
		});
		strictEqual(text(root), "test1");
		signal.value = 2;
		dispatch();
		assertViewState(view);
		strictEqual(text(root), "test2");
		dispose();
		strictEqual(text(root), "");
		strictEqual(viewText(view), "test2");
		signal.value = 3;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "test2");
	});

	await suite("Nest", async () => {
		await test("lifecycle", () => {
			const events: unknown[] = [];
			const signal = $(0);

			let view!: View;
			const dispose = capture(() => {
				view = <Nest watch={signal}>
					{value => {
						if (value === 0) {
							return undefined;
						}
						events.push(`+${value}`);
						teardown(() => {
							events.push(`-${value}`);
						});
						return <div>{value}</div> as HTMLElement;
					}}
				</Nest> as View;
				assertViewState(view);
			});

			strictEqual(viewText(view), "");
			assertEvents(events, []);

			signal.value = 1;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			strictEqual(viewText(view), "1");
			assertEvents(events, ["+1"]);

			signal.value = 2;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			strictEqual(viewText(view), "2");
			assertEvents(events, ["-1", "+2"]);

			dispose();
			assertViewState(view);
			assertEvents(events, ["-2"]);
		});

		await test("boundary", () => {
			const events: unknown[] = [];

			const inner = $<TestView | undefined>(undefined);

			let view!: View;
			capture(() => {
				view = <Nest watch={inner}>
					{inner => inner?.view}
				</Nest> as View;
				assertViewState(view);
				view.setBoundaryOwner(boundaryEvents(events));
				assertViewState(view);
			});

			strictEqual(viewText(view), "");

			inner.value = testView("a");
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			strictEqual(viewText(view), "afl");
			assertEvents(events, ["afl"]);

			inner.value.nextFirst();
			assertViewState(view);
			strictEqual(viewText(view), "af0l");
			assertEvents(events, ["af0l"]);

			inner.value.nextLast();
			assertViewState(view);
			strictEqual(viewText(view), "af0l1");
			assertEvents(events, ["af0l1"]);

			inner.value = testView("b");
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			strictEqual(viewText(view), "bfl");
			assertEvents(events, ["bfl"]);

			inner.value = undefined;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			strictEqual(viewText(view), "");
			assertEvents(events, [""]);
		});

		await test("render side effects", () => {
			const events: unknown[] = [];
			const signal = $(0);
			let view!: View;
			leak(() => {
				view = <Nest watch={signal}>
					{value => {
						lifecycleEvent(events, `${value}`);
						if (value < 3) {
							signal.value++;
							dispatch();
						}
						return value;
					}}
				</Nest> as View;
				assertViewState(view);
			});
			strictEqual(viewText(view), "3");
			assertEvents(events, ["s:0", "e:0", "s:1", "e:1", "s:2", "e:2", "s:3"]);
		});

		await test("render side effects, deferred dispatch", () => {
			const events: unknown[] = [];
			const signal = $(0);
			let view!: View;
			leak(() => {
				view = <Nest watch={signal}>
					{value => {
						lifecycleEvent(events, `${value}`);
						if (value < 3) {
							signal.value++;
						}
						return value;
					}}
				</Nest> as View;
				assertViewState(view);
			});
			strictEqual(viewText(view), "0");
			assertEvents(events, ["s:0"]);
			dispatch();
			strictEqual(viewText(view), "3");
			assertEvents(events, ["e:0", "s:1", "e:1", "s:2", "e:2", "s:3"]);
		});

		await suite("error handling", async () => {
			await test("expression, initialization", () => {
				const signal = $(42);
				throws(() => {
					capture(() => {
						<Nest watch={() => {
							signal.access();
							throw new Error("test");
						}}>
							{() => {
								throw new Error();
							}}
						</Nest> as View;
					});
				}, withMsg("test"));
				signal.value = 77;
			});

			await test("expression, signal update", () => {
				const signal = $(42);
				let view!: View;
				const dispose = capture(() => {
					view = <Nest watch={() => {
						const value = signal.value;
						if (value === 77) {
							throw new Error("test");
						}
						return value;
					}}>
						{value => value}
					</Nest> as View;
					assertViewState(view);
				});
				strictEqual(viewText(view), "42");

				signal.value = 77;
				causesRejection(dispatch, withMsg("test"));
				assertViewState(view);
				strictEqual(viewText(view), "42");

				signal.value = 123;
				dispatch();
				assertViewState(view);
				strictEqual(viewText(view), "123");

				dispose();
				signal.value = 11;
				assertViewState(view);
				strictEqual(viewText(view), "123");
			});

			await test("component, initialization", () => {
				const signal = $(42);
				throws(() => {
					capture(() => {
						<Nest watch={signal}>
							{() => {
								throw new Error("test");
							}}
						</Nest> as View;
					});
				}, withMsg("test"));
				signal.value = 77;
				dispatch();
			});

			await test("component, signal update", () => {
				const signal = $(42);
				let view!: View;
				const dispose = capture(() => {
					view = <Nest watch={signal}>
						{value => {
							if (value === 77) {
								throw new Error("test");
							}
							return value;
						}}
					</Nest> as View;
					assertViewState(view);
				});
				strictEqual(viewText(view), "42");

				signal.value = 77;
				causesRejection(dispatch, withMsg("test"));
				assertViewState(view);
				strictEqual(viewText(view), "42");

				signal.value = 123;
				dispatch();
				assertViewState(view);
				strictEqual(viewText(view), "123");

				dispose();
				signal.value = 11;
				assertViewState(view);
				strictEqual(viewText(view), "123");
			});
		});

		await test("component memo", () => {
			const events: unknown[] = [];
			const signal = $(0);

			function A() {
				lifecycleEvent(events, "a");
				return <>a{signal}</>;
			}

			function B() {
				lifecycleEvent(events, "b");
				return <>b{signal}</>;
			}

			const view = leak(() => {
				return <Nest watch={computed<Component>(() => signal.value < 2 ? A : B)}>
					{comp => comp()}
				</Nest> as View;
			});

			assertViewState(view);
			assertEvents(events, ["s:a"]);
			strictEqual(viewText(view), "a0");

			signal.value = 1;
			dispatch();
			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "a1");

			signal.value = 2;
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:a", "s:b"]);
			strictEqual(viewText(view), "b2");

			signal.value = 3;
			dispatch();
			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "b3");
		});

		await test("external state reset", () => {
			const events: unknown[] = [];
			const versioned = $obj();
			const count = $(0);

			const view = leak(() => {
				return <Nest watch={versioned}>
					{() => {
						const version = `v${count.value}`;
						lifecycleEvent(events, version);
						return <>{version}:{count}</>;
					}}
				</Nest> as View;
			});

			assertViewState(view);
			assertEvents(events, ["s:v0"]);
			strictEqual(viewText(view), "v0:0");

			count.value++;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "v0:1");

			versioned.notify();
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:v0", "s:v1"]);
			strictEqual(viewText(view), "v1:1");

			count.value++;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "v1:2");
		});

		await test("explicit component from signal", () => {
			const events: unknown[] = [];
			const comp = $<Component | undefined>(undefined);
			const versioned = $obj();
			const view = leak(() => <Nest watch={() => {
				versioned.access();
				return comp.value;
			}}>{c => c?.()}</Nest> as View);

			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "");

			comp.value = () => {
				lifecycleEvent(events, "a");
				return "a";
			};
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["s:a"]);
			strictEqual(viewText(view), "a");

			comp.value = () => {
				lifecycleEvent(events, "b");
				return "b";
			};
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:a", "s:b"]);
			strictEqual(viewText(view), "b");

			versioned.notify();
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:b", "s:b"]);
			strictEqual(viewText(view), "b");
		});

		await test("implicit component from signal", () => {
			const events: unknown[] = [];
			const comp = $<Component | undefined | null>(undefined);
			const versioned = $obj();
			const view = leak(() => <Nest watch={() => {
				versioned.access();
				return comp.value;
			}} /> as View);

			assertViewState(view);
			assertEvents(events, []);
			strictEqual(viewText(view), "");

			comp.value = () => {
				lifecycleEvent(events, "a");
				return "a";
			};
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["s:a"]);
			strictEqual(viewText(view), "a");

			comp.value = () => {
				lifecycleEvent(events, "b");
				return "b";
			};
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:a", "s:b"]);
			strictEqual(viewText(view), "b");

			versioned.notify();
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:b", "s:b"]);
			strictEqual(viewText(view), "b");

			comp.value = null;
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["e:b"]);
			strictEqual(viewText(view), "");
		});

		await suite("direct content reuse", async () => {
			await test("leading view, detached", () => {
				const signal = $obj();
				const inner = render(<>{0}{1}</>);
				assertViewState(inner);
				const outer = leak(() => {
					return <Nest watch={signal}>
						{() => <>{inner}x</>}
					</Nest> as View;
				});
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(outer), "01x");
				signal.notify();
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(outer), "01x");
			});

			await test("trailing view, detached", () => {
				const signal = $obj();
				const inner = render(<>{0}{1}</>);
				assertViewState(inner);
				const outer = leak(() => {
					return <Nest watch={signal}>
						{() => <>x{inner}</>}
					</Nest> as View;
				});
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(outer), "x01");
				signal.notify();
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(outer), "x01");
			});

			await test("leading view, attached", () => {
				const signal = $obj();
				const inner = render(<>{0}{1}</>);
				assertViewState(inner);
				const outer = leak(() => {
					return <Nest watch={signal}>
						{() => <>{inner}x</>}
					</Nest> as View;
				});
				assertViewState(inner);
				assertViewState(outer);
				const parent = render(<>a{outer}b</>);
				strictEqual(viewText(parent), "a01xb");
				signal.notify();
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(parent), "a01xb");
			});

			await test("trailing view, attached", () => {
				const signal = $obj();
				const inner = render(<>{0}{1}</>);
				assertViewState(inner);
				const outer = leak(() => {
					return <Nest watch={signal}>
						{() => <>x{inner}</>}
					</Nest> as View;
				});
				assertViewState(inner);
				assertViewState(outer);
				const parent = render(<>a{outer}b</>);
				strictEqual(viewText(parent), "ax01b");
				signal.notify();
				assertViewState(inner);
				assertViewState(outer);
				strictEqual(viewText(parent), "ax01b");
			});
		});
	});

	await test("Show", () => {
		const events: unknown[] = [];
		const signal = $(0);
		const versioned = $obj();

		const view = leak(() => {
			return <Show when={() => {
				versioned.access();
				return signal.value;
			}} else={() => {
				events.push("+f");
				teardown(() => {
					events.push("-f");
				});
				return "f";
			}}>
				{value => {
					events.push(`+${value}`);
					teardown(() => {
						events.push(`-${value}`);
					});
					return value;
				}}
			</Show> as View;
		});

		assertViewState(view);
		strictEqual(viewText(view), "f");
		assertEvents(events, ["+f"]);

		signal.value = 1;
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "1");
		assertEvents(events, ["-f", "+1"]);

		signal.value = 2;
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "2");
		assertEvents(events, ["-1", "+2"]);

		signal.value = 2;
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		assertEvents(events, []);

		versioned.notify();
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "2");
		assertEvents(events, []);

		signal.value = 0;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "f");
		assertEvents(events, ["-2", "+f"]);

		signal.value = 0;
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		assertEvents(events, []);

		versioned.notify();
		assertEvents(events, []);
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "f");
		assertEvents(events, []);
	});

	await suite("For", async () => {
		function sequenceTest(sequence: number[][], prefix: string | null, suffix: string | null) {
			const events: unknown[] = [];
			const signal = $(sequence[0]);

			let view!: View;
			let inner!: View;
			const dispose = capture(() => {
				inner = <For each={signal}>
					{(value, index) => {
						events.push(`+${value}`);
						teardown(() => {
							events.push(`-${value}`);
						});
						return <>[{value}:{index}]</>;
					}}
				</For> as View;

				view = render([
					...(prefix === null ? [] : [prefix]),
					inner,
					...(suffix === null ? [] : [suffix]),
				]);
			});

			assertState(sequence[0]);
			assertEvents(events, computeMapArrayDiffEvents([], sequence[0]));

			for (let i = 1; i < sequence.length; i++) {
				signal.value = sequence[i];
				assertEvents(events, []);
				dispatch();
				assertState(sequence[i]);
				assertEvents(events, computeMapArrayDiffEvents(sequence[i - 1], sequence[i]));
			}

			dispose();
			assertState(sequence[sequence.length - 1]);
			assertEvents(events, computeMapArrayDiffEvents(sequence[sequence.length - 1], []));

			function assertState(values: number[]) {
				strictEqual(viewText(view), (prefix ?? "") + values.map((v, i) => `[${v}:${i}]`).join("") + (suffix ?? ""));
				assertViewState(view);
				assertViewState(inner);
			}
		}

		function contextSequenceTest(sequence: number[][]) {
			sequenceTest(sequence, null, null);
			sequenceTest(sequence, "prefix", "suffix");
			sequenceTest(sequence, "prefix", null);
			sequenceTest(sequence, null, "suffix");
		}

		await test("fixed sequence", () => {
			contextSequenceTest([
				[1, 2, 3, 4, 5],
				[2, 4],
				[1, 4, 3, 2, 5],
				[],
				[1, 2, 3, 4, 5],
				[5, 3, 1],
				[2, 4],
				[1, 2, 3, 4, 5, 6, 7],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 2, 1, 1, 5, 5],
				[2, 1, 5, 3, 2, 1, 3, 5, 2, 5, 1],
				[3, 5, 1, 2],
				[1, 1, 3, 2, 2, 5, 2, 5, 1, 2],
				[1, 2, 1, 5, 3, 2, 2, 1, 2, 5],
				[1, 2, 2, 5, 2],
				[2, 5, 3, 2, 2],
				[2, 5, 2, 5, 3, 2, 2],
				[2, 5, 2, 5, 3, 2, 2, 5, 3],
				[2, 5, 1, 3, 2, 2],
				[2, 5, 1, 2, 5, 3, 2, 2],
				[2, 5, 1, 2, 5, 3, 2, 2, 5, 3],
				[1, 2, 3, 4, 5, 6, 7],
				[1, 2, 3, 4, 5, 6, 7],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 2, 1, 1, 5, 5],
				[2, 2, 1, 1, 5, 5],
				[1, 2, 3, 4, 5, 6, 7, 8, 9],
				[1, 5, 6, 7, 8, 2, 3, 4, 9],
				[1, 2, 3, 4, 5, 6, 7, 8, 9],
				[1, 6, 7, 8, 2, 3, 4, 5, 9],
			]);
		});

		await suite("random sequences", async () => {
			function randomSequenceTest(count: number, maxLength: number, maxValue: number) {
				return () => {
					const sequence: number[][] = [];
					for (let i = 0; i < count; i++) {
						const values: number[] = [];
						const length = Math.floor(Math.random() * maxLength);
						for (let v = 0; v < length; v++) {
							values.push(1 + Math.floor(Math.random() * maxValue));
						}
						sequence.push(values);
					}
					contextSequenceTest(sequence);
				};
			}

			await test(randomSequenceTest(256, 16, 8));
			await test(randomSequenceTest(256, 8, 16));
		});
	});

	await suite("Index", async () => {
		function sequenceTest(sequence: number[][], prefix: string | null, suffix: string | null) {
			const events: unknown[] = [];
			const signal = $(sequence[0]);

			let view!: View;
			let inner!: View;
			const dispose = capture(() => {
				inner = <Index each={signal}>
					{(value, index) => {
						events.push(`+${index}`);
						teardown(() => {
							events.push(`-${index}`);
						});
						return <>[{value}:{index}]</>;
					}}
				</Index> as View;

				view = render([
					...(prefix === null ? [] : [prefix]),
					inner,
					...(suffix === null ? [] : [suffix]),
				]);
			});

			assertState(sequence[0]);
			assertEvents(events, computeDiffEvents([], sequence[0]));

			for (let i = 1; i < sequence.length; i++) {
				signal.value = sequence[i];
				assertEvents(events, []);
				dispatch();
				assertState(sequence[i]);
				assertEvents(events, computeDiffEvents(sequence[i - 1], sequence[i]));
			}

			dispose();
			assertState(sequence[sequence.length - 1]);
			assertEvents(events, computeDiffEvents(sequence[sequence.length - 1], []));

			function computeDiffEvents(prev: number[], next: number[]) {
				const events: unknown[] = [];
				let length = prev.length;
				while (length < next.length) {
					events.push(`+${length}`);
					length++;
				}
				while (length > next.length) {
					length--;
					events.push(`-${length}`);
				}
				return events;
			}

			function assertState(values: number[]) {
				assertViewState(view);
				assertViewState(inner);
				strictEqual(viewText(view), (prefix ?? "") + values.map((v, i) => `[${v}:${i}]`).join("") + (suffix ?? ""));
			}
		}

		function contextSequenceTest(sequence: number[][]) {
			sequenceTest(sequence, null, null);
			sequenceTest(sequence, "prefix", "suffix");
			sequenceTest(sequence, "prefix", null);
			sequenceTest(sequence, null, "suffix");
		}

		await test("fixed sequence", () => {
			contextSequenceTest([
				[1, 2, 3, 4, 5],
				[2, 4],
				[1, 4, 3, 2, 5],
				[],
				[1, 2, 3, 4, 5],
				[5, 3, 1],
				[2, 4],
				[1, 2, 3, 4, 5, 6, 7],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 2, 1, 1, 5, 5],
				[2, 1, 5, 3, 2, 1, 3, 5, 2, 5, 1],
				[3, 5, 1, 2],
				[1, 1, 3, 2, 2, 5, 2, 5, 1, 2],
				[1, 2, 1, 5, 3, 2, 2, 1, 2, 5],
				[1, 2, 2, 5, 2],
				[2, 5, 3, 2, 2],
				[2, 5, 2, 5, 3, 2, 2],
				[2, 5, 2, 5, 3, 2, 2, 5, 3],
				[2, 5, 1, 3, 2, 2],
				[2, 5, 1, 2, 5, 3, 2, 2],
				[2, 5, 1, 2, 5, 3, 2, 2, 5, 3],
				[1, 2, 3, 4, 5, 6, 7],
				[1, 2, 3, 4, 5, 6, 7],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 9, 10, 7, 8, 1, 5],
				[2, 2, 1, 1, 5, 5],
				[2, 2, 1, 1, 5, 5],
				[1, 2, 3, 4, 5, 6, 7, 8, 9],
				[1, 5, 6, 7, 8, 2, 3, 4, 9],
				[1, 2, 3, 4, 5, 6, 7, 8, 9],
				[1, 6, 7, 8, 2, 3, 4, 5, 9],
			]);
		});

		await suite("random sequences", async () => {
			function randomSequenceTest(count: number, maxLength: number, maxValue: number) {
				return () => {
					const sequence: number[][] = [];
					for (let i = 0; i < count; i++) {
						const values: number[] = [];
						const length = Math.floor(Math.random() * maxLength);
						for (let v = 0; v < length; v++) {
							values.push(1 + Math.floor(Math.random() * maxValue));
						}
						sequence.push(values);
					}
					contextSequenceTest(sequence);
				};
			}

			await test(randomSequenceTest(256, 16, 8));
			await test(randomSequenceTest(256, 8, 16));
		});

		await test("render side effects", () => {
			const events: unknown[] = [];
			const signal = $([1]);
			const view = leak(() => {
				return <Index each={signal}>
					{(value, index) => {
						lifecycleEvent(events, String(index));
						if (index === 1) {
							signal.value = [5];
						}
						return value;
					}}
				</Index> as View;
			});
			assertViewState(view);
			assertEvents(events, ["s:0"]);
			strictEqual(viewText(view), "1");
			signal.value = [2, 3, 4];
			assertEvents(events, []);
			dispatch();
			assertViewState(view);
			assertEvents(events, ["s:1", "s:2", "e:2", "e:1"]);
			strictEqual(viewText(view), "5");
		});

		await test("component isolation", () => {
			const values = $([1]);
			const signal = $(1);
			const view = leak(() => {
				return <Index each={values}>
					{value => {
						const signalValue = signal.value;
						return () => value() + signalValue;
					}}
				</Index> as View;
			});
			strictEqual(viewText(view), "2");
			signal.value++;
			dispatch();
			strictEqual(viewText(view), "2");
			values.value = [2];
			dispatch();
			strictEqual(viewText(view), "3");
			values.value = [];
			dispatch();
			values.value = [2];
			dispatch();
			strictEqual(viewText(view), "4");
		});
	});

	await suite("movable", async () => {
		function captureAssertBoundary(view: View) {
			const { first, last } = view;
			return () => {
				strictEqual(view.first, first);
				strictEqual(view.last, last);
			};
		}

		await test("detached usage", () => {
			const inner = $(1);
			const component = leak(() => movable(<>inner:{inner}</>));

			const a = component();
			const assertBoundaryA = captureAssertBoundary(a);
			assertViewState(a);
			strictEqual(viewText(a), "inner:1");

			const b = component();
			const assertBoundaryB = captureAssertBoundary(b);
			assertViewState(a);
			assertViewState(b);
			assertBoundaryA();
			strictEqual(viewText(a), "");
			strictEqual(a.first instanceof ENV.current.Comment, true);
			strictEqual(a.first.nextSibling, a.last);
			strictEqual(a.last instanceof ENV.current.Comment, true);
			strictEqual(viewText(b), "inner:1");

			inner.value = 2;
			dispatch();
			assertViewState(a);
			assertViewState(b);
			strictEqual(viewText(a), "");
			strictEqual(viewText(b), "inner:2");

			const d = component();
			const assertBoundaryD = captureAssertBoundary(d);
			assertViewState(a);
			assertViewState(b);
			assertBoundaryA();
			assertBoundaryB();

			inner.value = 3;
			dispatch();

			assertViewState(a);
			assertViewState(b);
			strictEqual(viewText(b), "");
			strictEqual(b.first instanceof ENV.current.Comment, true);
			strictEqual(b.first.nextSibling, b.last);
			strictEqual(b.last instanceof ENV.current.Comment, true);
			notStrictEqual(a.first, b.first);

			const c = component();
			const assertBoundaryC = captureAssertBoundary(c);
			assertViewState(a);
			assertViewState(b);
			assertViewState(c);
			assertBoundaryA();
			assertBoundaryB();
			assertBoundaryD();
			strictEqual(text(c.detach()), "inner:3");
			assertViewState(c);
			assertBoundaryC();
		});

		await test("lifecycle", () => {
			const component = leak(() => movable(<>test</>));
			let a!: View;
			let assertBoundary!: () => void;
			const disposeA = capture(() => {
				const m = component();
				assertBoundary = captureAssertBoundary(m);
				a = render(<>0{m}1</>);
			});
			strictEqual(viewText(a), "0test1");
			disposeA();
			assertBoundary();
			component();
			strictEqual(viewText(a), "01");
			assertBoundary();
			const b = leak(() => render(<>2{component()}3</>));
			strictEqual(viewText(a), "01");
			strictEqual(viewText(b), "2test3");
			assertBoundary();
		});
	});

	await test("Attach", async () => {
		const signal = $(false);
		const inner = $(1);
		const versioned = $obj();

		const view = leak(() => {
			return <Attach when={() => {
				versioned.access();
				return signal.value;
			}}>
				inner:{inner}
			</Attach> as View;
		});
		assertViewState(view);

		inner.value = 2;
		assertViewState(view);
		strictEqual(viewText(view), "");
		signal.value = true;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "inner:2");
		inner.value = 3;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "inner:3");
		signal.value = false;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "");
		inner.value = 4;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "");
		signal.value = true;
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "inner:4");
		versioned.notify();
		dispatch();
		assertViewState(view);
		strictEqual(viewText(view), "inner:4");
	});
});
