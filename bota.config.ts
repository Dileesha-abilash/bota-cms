import { defineBota } from "./src/packages/core";

const bota = defineBota({
  validation(args) {
    return { pasta: 12 };
  },
  posts: {
    create: {},
    update: {
        "handler"(args) {
            
        },"validation"(args) {
            return 
        },
    },
  },
});
