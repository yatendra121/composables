const isValidDate = (value: Date) => !Number.isNaN(value.getTime());

// Inputs are typed `object`, not `Record<string, unknown>`: a value typed with an
// `interface` has no index signature and would not be assignable to a Record.
export const objectToFormData = (obj: object, form?: FormData, namespace?: string): FormData => {
    const fd = form ?? new FormData();
    const source = obj as Record<string, unknown>;

    for (const property in source) {
        if (!Object.hasOwn(source, property)) continue;

        const formKey = namespace ? `${namespace}[${property}]` : property;
        const value = source[property];

        if (value instanceof Date) {
            if (isValidDate(value)) fd.append(formKey, value.toISOString());
        } else if (value instanceof Blob) {
            // Covers File too: FormData keeps a File's own name.
            fd.append(formKey, value);
        } else if (value !== null && typeof value === "object") {
            objectToFormData(value, fd, formKey);
        } else if (value || value === 0 || value === false) {
            fd.append(formKey, String(value));
        }
    }

    return fd;
};

export const objectToQueryString = (obj: object, prefix?: string): string => {
    const str: string[] = [];
    const source = obj as Record<string, unknown>;

    for (const p in source) {
        if (!Object.hasOwn(source, p)) continue;

        const k = prefix ? `${prefix}[${p}]` : p;
        const raw = source[p];
        // A Date has no own keys, so it would otherwise recurse into nothing and vanish.
        const v = raw instanceof Date ? (isValidDate(raw) ? raw.toISOString() : "") : raw;
        const value =
            v !== null && typeof v === "object"
                ? objectToQueryString(v, k)
                : `${encodeURIComponent(k)}=${encodeURIComponent(String(v ?? ""))}`;
        if (value) {
            str.push(value);
        }
    }

    return str.join("&");
};
