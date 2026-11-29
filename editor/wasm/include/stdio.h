/* freestanding stand-in for the wasm build: the Z80 core only prints diagnostics */
#ifndef WASM_STDIO_H
#define WASM_STDIO_H
typedef struct FILE FILE;
#define stderr ((FILE *)0)
#ifndef NULL
#define NULL ((void *)0)
#endif
#define printf(...) ((void)0)
#define fprintf(...) ((void)0)
#endif
