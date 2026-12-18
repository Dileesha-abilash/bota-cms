import { Node } from "ts-morph";

export type ValidationTree = {
    [key: string]: string | ValidationTree | undefined;
};

type CustomFunctionConfig = {
    name: string;
    tables: readonly string[];
    methods?: readonly string[];
    roles?: readonly string[];
};

export function extractValidationTree(
    tables: readonly string[],
    methods: readonly string[],
    roles: readonly string[],
    functions: readonly CustomFunctionConfig[],
    apiConfig: Node,
    defaultRole: string,
    validationOverrides: ReadonlyMap<string, string | undefined> = new Map(),
): ValidationTree {
    if (!Node.isObjectLiteralExpression(apiConfig)) {
        throw new Error("Invalid API configuration");
    }

    const root = apiConfig;
    const tree: ValidationTree = {};

    // Extract an expression from a function body
    function extractBody(body: Node | undefined): string {
        if (!body) {
            throw new Error("Validation body is missing");
        }

        // Arrow function with a direct expression
        if (!Node.isBlock(body)) {
            return body.getText();
        }

        const statements = body.getStatements();

        if (
            statements.length !== 1 ||
            !Node.isReturnStatement(statements[0])
        ) {
            throw new Error(
                "Validation must contain a single return statement",
            );
        }

        const expression = statements[0].getExpression();

        if (!expression) {
            throw new Error("Validation return expression is missing");
        }

        return expression.getText();
    }

    // Extract validation from a specific configuration path
    function getValidation(path: string[]): string | undefined {
        let current = root;

        for (const key of path) {
            const property = current.getProperty(key);

            if (!Node.isPropertyAssignment(property)) {
                return undefined;
            }

            const initializer = property.getInitializer();

            if (!Node.isObjectLiteralExpression(initializer)) {
                return undefined;
            }

            current = initializer;
        }

        const validation = current.getProperty("validation");

        if (!validation) return undefined;

        // Method declaration
        // validation(args) { return type({...}) }
        if (Node.isMethodDeclaration(validation)) {
            return extractBody(validation.getBody());
        }

        if (Node.isPropertyAssignment(validation)) {
            const initializer = validation.getInitializer();

            if (!initializer) return undefined;

            // Arrow function or function expression
            if (
                Node.isArrowFunction(initializer) ||
                Node.isFunctionExpression(initializer)
            ) {
                return extractBody(initializer.getBody());
            }

            // Direct schema assignment
            // validation: type({...})
            return initializer.getText();
        }

        throw new Error(
            `Unsupported validation at ${path.join(".") || "global"}`,
        );
    }

    // Resolve validation using fallback priority
    function resolveValidation(
        table: string,
        method: string,
        role: string,
        customFunction?: string,
    ): string | undefined {
        const endpoint = JSON.stringify(customFunction
            ? [table, method, role, customFunction]
            : [table, method, role]);
        if (validationOverrides.has(endpoint)) return validationOverrides.get(endpoint);

        const paths: string[][] = [];

        // Custom function fallback
        if (customFunction) {
            paths.push([table, method, role, customFunction]);

            if (role !== defaultRole) {
                paths.push([
                    table,
                    method,
                    defaultRole,
                    customFunction,
                ]);
            }

            paths.push(
                [table, method, customFunction],
                [table, customFunction],
                [customFunction],
            );
        }

        // Default validation fallback
        paths.push([table, method, role]);

        if (role !== defaultRole) {
            paths.push([table, method, defaultRole]);
        }

        paths.push(
            [table, method],
            [table],
            [],
        );

        // First matching validation wins
        for (const path of paths) {
            const validation = getValidation(path);

            if (validation !== undefined) {
                return validation;
            }
        }

        return undefined;
    }

    // Generate the resolved validation tree
    for (const table of tables) {
        const tableTree: ValidationTree = {};

        for (const method of methods) {
            const methodTree: ValidationTree = {};

            // Default method validations
            for (const role of roles) {
                methodTree[role] = resolveValidation(
                    table,
                    method,
                    role,
                );
            }

            // Custom function validations
            for (const fn of functions) {
                if (!fn.tables.includes(table)) continue;

                if (
                    fn.methods !== undefined &&
                    !fn.methods.includes(method)
                ) {
                    continue;
                }

                const customTree: ValidationTree = {};

                for (const role of roles) {
                    if (
                        fn.roles !== undefined &&
                        !fn.roles.includes(role)
                    ) {
                        continue;
                    }

                    customTree[role] = resolveValidation(
                        table,
                        method,
                        role,
                        fn.name,
                    );
                }

                if (Object.keys(customTree).length > 0) {
                    methodTree[fn.name] = customTree;
                }
            }

            tableTree[method] = methodTree;
        }

        tree[table] = tableTree;
    }

    return tree;
}