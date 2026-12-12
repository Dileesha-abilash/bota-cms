import "bota-cms";

declare module "bota-cms" {
    interface BotaRegistry {
        "validation"?: (args: Request) => unknown;
        "handler"?: (args: { pasta: number; }) => unknown;
        "onSuccess"?: (args: unknown) => void;
        "onError"?: (args: Error) => void;
        "posts"?: {
                "validation"?: (args: Request) => unknown
                ;
                "handler"?: (args: { pasta: number; }) => unknown
                ;
                "onSuccess"?: (args: unknown) => void
                ;
                "onError"?: (args: Error) => void
                ;
                "create": {
                    "validation"?: (args: Request) => unknown
                    ;
                    "handler"?: (args: { pasta: number; }) => unknown
                    ;
                    "onSuccess"?: (args: unknown) => void
                    ;
                    "onError"?: (args: Error) => void
                    ;
                }
                ;
                "update": {
                    "validation"?: (args: Request) => unknown
                    ;
                    "handler"?: (args: { pasta: number; }) => unknown
                    ;
                    "onSuccess"?: (args: unknown) => void
                    ;
                    "onError"?: (args: Error) => void
                    ;
                }
                ;
            };
        "users"?: {
                "validation"?: (args: Request) => unknown
                ;
                "handler"?: (args: { pasta: number; }) => unknown
                ;
                "onSuccess"?: (args: unknown) => void
                ;
                "onError"?: (args: Error) => void
                ;
                "create": {
                    "validation"?: (args: Request) => unknown
                    ;
                    "handler"?: (args: { pasta: number; }) => unknown
                    ;
                    "onSuccess"?: (args: unknown) => void
                    ;
                    "onError"?: (args: Error) => void
                    ;
                }
                ;
                "update": {
                    "validation"?: (args: Request) => unknown
                    ;
                    "handler"?: (args: { pasta: number; }) => unknown
                    ;
                    "onSuccess"?: (args: unknown) => void
                    ;
                    "onError"?: (args: Error) => void
                    ;
                }
                ;
            };
    }
}
