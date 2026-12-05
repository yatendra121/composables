import { objectToFormData, objectToQueryString } from "../form";
import { describe, expect, test, it, vi } from "vitest";
import { computed, customRef, reactive, readonly, ref, shallowReactive, shallowRef, toRef } from "vue";

/** Declared as an interface on purpose: interfaces have no implicit index signature. */
interface Profile {
    name: string;
    address: { city: string };
}

describe("objectToFormData", () => {
    test("returns a FormData instance", () => {
        const formData = objectToFormData({ firstName: "John", lastName: "Doe" });
        expect(formData).toBeInstanceOf(FormData);
        expect(formData.get("firstName")).toBe("John");
        expect(formData.get("lastName")).toBe("Doe");
    });

    test("nests top-level keys under a prefix, as objectToQueryString does", () => {
        const formData = objectToFormData({ name: "John", address: { city: "Agra" } }, "user");

        expect(formData.get("user[name]")).toBe("John");
        expect(formData.get("user[address][city]")).toBe("Agra");
        expect(formData.has("name")).toBe(false);
    });

    test("flattens nested objects using bracket notation", () => {
        const data = {
            name: "John Doe",
            address: { street: "123 Main St", city: "Anytown", state: "CA" }
        };

        const formData = objectToFormData(data);

        expect(formData.get("name")).toBe("John Doe");
        expect(formData.get("address[street]")).toBe("123 Main St");
        expect(formData.get("address[city]")).toBe("Anytown");
        expect(formData.get("address[state]")).toBe("CA");
    });

    test("flattens deeply nested objects (3 levels)", () => {
        const data = { a: { b: { c: "deep" } } };

        const formData = objectToFormData(data);

        expect(formData.get("a[b][c]")).toBe("deep");
    });

    test("treats arrays as objects keyed by index", () => {
        const data = { tags: ["x", "y", "z"] };

        const formData = objectToFormData(data);

        expect(formData.get("tags[0]")).toBe("x");
        expect(formData.get("tags[1]")).toBe("y");
        expect(formData.get("tags[2]")).toBe("z");
    });

    test("serializes Date values to ISO strings", () => {
        const data = { name: "John Doe", dob: new Date("1980-01-01") };

        const formData = objectToFormData(data);

        expect(formData.get("dob")).toBe("1980-01-01T00:00:00.000Z");
    });

    test("appends File values with their filename", () => {
        const file = new File(["hello"], "greeting.txt", { type: "text/plain" });
        const data = { document: file };

        const formData = objectToFormData(data);
        const stored = formData.get("document");

        expect(stored).toBeInstanceOf(File);
        expect((stored as File).name).toBe("greeting.txt");
    });

    test("appends Blob values (without a filename)", () => {
        const data = {
            name: "John Doe",
            avatar: new Blob(["avatar-data"], { type: "image/png" })
        };

        const formData = objectToFormData(data);
        const blob = formData.get("avatar");

        expect(blob).toBeInstanceOf(Blob);
        expect((blob as Blob).type).toBe("image/png");
    });

    test("ignores null and undefined values", () => {
        const data = { name: "John Doe", age: null, phone: undefined };

        const formData = objectToFormData(data);

        expect(formData.get("name")).toBe("John Doe");
        expect(formData.get("age")).toBeNull();
        expect(formData.get("phone")).toBeNull();
    });

    test("coerces non-empty primitives to strings", () => {
        const data = { count: 5, active: true };

        const formData = objectToFormData(data);

        expect(formData.get("count")).toBe("5");
        expect(formData.get("active")).toBe("true");
    });

    test("keeps 0 and false, which are real values", () => {
        const formData = objectToFormData({ zero: 0, flag: false, nested: { zero: 0 } });

        expect(formData.get("zero")).toBe("0");
        expect(formData.get("flag")).toBe("false");
        expect(formData.get("nested[zero]")).toBe("0");
    });

    test("still drops empty strings", () => {
        const formData = objectToFormData({ empty: "", kept: "yes" });

        expect(formData.get("empty")).toBeNull();
        expect(formData.get("kept")).toBe("yes");
    });

    test("skips an invalid Date instead of throwing", () => {
        const formData = objectToFormData({ bad: new Date("nope"), kept: "yes" });

        expect(formData.get("bad")).toBeNull();
        expect(formData.get("kept")).toBe("yes");
    });

    test("does not need a global File, which Node 18 lacks", () => {
        vi.stubGlobal("File", undefined);
        try {
            const formData = objectToFormData({ nested: { a: 1 }, blob: new Blob(["x"]) });

            expect(formData.get("nested[a]")).toBe("1");
            expect(formData.get("blob")).toBeInstanceOf(Blob);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    test("only copies own enumerable properties", () => {
        const proto = { inherited: "nope" };
        const data = Object.create(proto);
        data.own = "yes";

        const formData = objectToFormData(data);

        expect(formData.get("own")).toBe("yes");
        expect(formData.get("inherited")).toBeNull();
    });
});

describe("interface-typed input", () => {
    const profile: Profile = { name: "Jo", address: { city: "Pune" } };

    test("objectToFormData accepts a value typed with an interface", () => {
        const fd = objectToFormData(profile);
        expect(fd.get("name")).toBe("Jo");
        expect(fd.get("address[city]")).toBe("Pune");
    });

    test("objectToQueryString accepts a value typed with an interface", () => {
        expect(objectToQueryString(profile)).toBe("name=Jo&address%5Bcity%5D=Pune");
    });
});

describe("objectToQueryString", () => {
    it("returns an empty string for an empty object", () => {
        expect(objectToQueryString({})).toBe("");
    });

    it("converts a simple object to a query string", () => {
        const obj = { name: "John Doe", age: 30, active: true };
        expect(objectToQueryString(obj)).toBe("name=John%20Doe&age=30&active=true");
    });

    it("encodes nested objects with bracketed (and percent-encoded) keys", () => {
        const obj = {
            user: { name: "John Doe", age: 30, active: true },
            location: { city: "New York", state: "NY" }
        };

        expect(objectToQueryString(obj)).toBe(
            "user%5Bname%5D=John%20Doe&user%5Bage%5D=30&user%5Bactive%5D=true&location%5Bcity%5D=New%20York&location%5Bstate%5D=NY"
        );
    });

    it("encodes arrays by index", () => {
        expect(objectToQueryString({ ids: [1, 2] })).toBe("ids%5B0%5D=1&ids%5B1%5D=2");
    });

    it("keeps falsy scalars (0 and false)", () => {
        expect(objectToQueryString({ a: 0, b: false })).toBe("a=0&b=false");
    });

    it("leaves out null, undefined, empty strings and NaN, like objectToFormData", () => {
        expect(objectToQueryString({ a: null, b: undefined, c: "", d: NaN, e: 1 })).toBe("e=1");
    });

    it("percent-encodes reserved characters in keys and values", () => {
        expect(objectToQueryString({ q: "a&b c" })).toBe("q=a%26b%20c");
    });

    it("applies an explicit prefix to top-level keys", () => {
        expect(objectToQueryString({ x: 1 }, "p")).toBe("p%5Bx%5D=1");
    });

    it("serializes Date values to ISO strings, nested ones too", () => {
        const date = new Date("2024-01-15T10:00:00.000Z");
        expect(decodeURIComponent(objectToQueryString({ from: date, range: { to: date } }))).toBe(
            "from=2024-01-15T10:00:00.000Z&range[to]=2024-01-15T10:00:00.000Z"
        );
    });

    it("leaves out an invalid Date instead of throwing", () => {
        expect(objectToQueryString({ from: new Date("nope"), b: 1 })).toBe("b=1");
    });

    it("leaves out a Blob, which a query string can't carry", () => {
        expect(objectToQueryString({ file: new Blob(["x"]), b: 1 })).toBe("b=1");
    });

    it("omits nested empty objects (they produce no pairs)", () => {
        expect(objectToQueryString({ a: {}, b: 1 })).toBe("b=1");
    });
});

describe("objectToFormData and objectToQueryString agree", () => {
    test("they send the same keys and values for the same input", () => {
        const input = {
            name: "Jo",
            zero: 0,
            off: false,
            empty: "",
            none: null,
            missing: undefined,
            nan: NaN,
            bad: new Date("nope"),
            at: new Date("2024-01-15T10:00:00.000Z"),
            tags: ["a", "b"],
            address: { city: "Pune", pin: null },
            nothing: {}
        };

        const fromFormData = [...objectToFormData(input).entries()];
        const fromQuery = objectToQueryString(input)
            .split("&")
            .map((pair) => pair.split("=").map(decodeURIComponent));

        expect(fromQuery).toEqual(fromFormData);
        expect(fromQuery.map(([key]) => key)).toEqual([
            "name",
            "zero",
            "off",
            "at",
            "tags[0]",
            "tags[1]",
            "address[city]"
        ]);
    });
});

describe("refs and reactive objects", () => {
    test("reads refs through, at any depth", () => {
        const name = ref("Ann");
        const tags = ref(["a", "b"]);
        const obj = { name, profile: { age: ref(0) }, tags };

        expect(objectToQueryString(obj)).toBe(
            "name=Ann&profile%5Bage%5D=0&tags%5B0%5D=a&tags%5B1%5D=b"
        );
        const fd = objectToFormData(obj);
        expect([...fd.keys()]).toEqual(["name", "profile[age]", "tags[0]", "tags[1]"]);
    });

    test("accepts a ref holding the object", () => {
        const form = ref({ name: "Ann", city: "X" });

        expect(objectToQueryString(form)).toBe("name=Ann&city=X");
        expect(objectToFormData(form).get("name")).toBe("Ann");
    });

    test("reads a reactive object like a plain one", () => {
        const form = reactive({ name: "Ann", when: new Date(0), file: new Blob(["x"]), nested: { n: 1 } });
        const fd = objectToFormData(form);

        expect(fd.get("when")).toBe("1970-01-01T00:00:00.000Z");
        expect(fd.get("file")).toBeInstanceOf(Blob);
        expect(fd.get("nested[n]")).toBe("1");
    });

    test("a computed query string follows the reactive object it reads", () => {
        const filters = reactive({ status: 1, tags: [] as string[] });
        const query = computed(() => objectToQueryString(filters));

        expect(query.value).toBe("status=1");
        filters.tags.push("x");
        expect(query.value).toBe("status=1&tags%5B0%5D=x");
    });
});

describe("shapes an app sends", () => {
    test("an array of objects nests each by index", () => {
        const order = { items: [{ sku: "a", qty: 2 }, { sku: "b", qty: 0 }] };

        expect(objectToQueryString(order)).toBe(
            "items%5B0%5D%5Bsku%5D=a&items%5B0%5D%5Bqty%5D=2&items%5B1%5D%5Bsku%5D=b&items%5B1%5D%5Bqty%5D=0"
        );
        expect([...objectToFormData(order).entries()]).toEqual([
            ["items[0][sku]", "a"],
            ["items[0][qty]", "2"],
            ["items[1][sku]", "b"],
            ["items[1][qty]", "0"]
        ]);
    });

    test("several files upload under indexed keys, keeping their names", () => {
        const files = [new File(["a"], "a.png"), new File(["b"], "b.png")];

        const fd = objectToFormData({ attachments: files }, "post");

        expect((fd.get("post[attachments][0]") as File).name).toBe("a.png");
        expect((fd.get("post[attachments][1]") as File).name).toBe("b.png");
    });

    test("a computed value inside the object is read through", () => {
        const first = ref("Ann");
        const form = { name: computed(() => `${first.value} Lee`), active: true };

        expect(objectToQueryString(form)).toBe("name=Ann%20Lee&active=true");
        first.value = "Bob";
        expect(objectToFormData(form).get("name")).toBe("Bob Lee");
    });

    test("every kind of ref and proxy Vue makes is read through", () => {
        const name = ref("Ann");
        const form = reactive({ city: "X" });
        const values = {
            shallow: shallowRef("s"),
            custom: customRef((track) => ({ get: () => (track(), "c"), set: () => {} })),
            prop: toRef(form, "city"),
            getterRef: toRef(() => name.value),
            readonlyRef: readonly(name),
            readonlyForm: readonly(form),
            shallowForm: shallowReactive({ n: 1 })
        };

        expect(objectToQueryString(values)).toBe(
            "shallow=s&custom=c&prop=X&getterRef=Ann&readonlyRef=Ann&readonlyForm%5Bcity%5D=X&shallowForm%5Bn%5D=1"
        );
    });

    test("a cycle through readonly() of a reactive() object is caught", () => {
        const form = reactive({ self: undefined as unknown });
        form.self = readonly(form);

        expect(() => objectToQueryString(form)).toThrow(TypeError);
    });

    test("a ref's later value is read on each call, not when the ref was passed", () => {
        const form = ref({ q: "a" });

        expect(objectToQueryString(form)).toBe("q=a");
        form.value = { q: "b" };
        expect(objectToQueryString(form)).toBe("q=b");
    });
});

describe("unexpected values", () => {
    test("functions and symbols are left out, as JSON.stringify does", () => {
        const obj = { name: "a", onChange: () => 1, method() {}, tag: Symbol("x"), big: 10n };

        expect(objectToQueryString(obj)).toBe("name=a&big=10");
        expect([...objectToFormData(obj).keys()]).toEqual(["name", "big"]);
    });

    test("an object that contains itself throws a TypeError naming the key", () => {
        const node: { name: string; parent?: unknown; children: unknown[] } = { name: "root", children: [] };
        node.children.push({ name: "leaf", parent: node });

        expect(() => objectToQueryString(node)).toThrow(TypeError);
        expect(() => objectToQueryString(node)).toThrow("children[0][parent]");
        expect(() => objectToFormData(node)).toThrow(TypeError);
    });

    test("a cycle through a reactive() proxy is caught too", () => {
        const form = reactive({ name: "a", self: undefined as unknown });
        form.self = form;

        expect(() => objectToQueryString(form)).toThrow(TypeError);
    });

    test("the same object twice, side by side, is not a cycle", () => {
        const address = { city: "X" };

        expect(objectToQueryString({ home: address, work: address })).toBe(
            "home%5Bcity%5D=X&work%5Bcity%5D=X"
        );
    });

    test("an object used again after a sibling cycle check still works", () => {
        const shared = { a: 1 };
        const obj = { first: { inner: shared }, second: shared };

        expect(objectToQueryString(obj)).toBe("first%5Binner%5D%5Ba%5D=1&second%5Ba%5D=1");
    });

    test.each([null, undefined])("%s gives an empty result", (value) => {
        expect(objectToQueryString(value)).toBe("");
        expect([...objectToFormData(value).keys()]).toEqual([]);
    });

    test("a ref holding undefined, like a form that hasn't loaded, gives an empty result", () => {
        const form = ref<{ name: string }>();

        expect(objectToQueryString(form)).toBe("");
        expect([...objectToFormData(form).keys()]).toEqual([]);
    });
});
