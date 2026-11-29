/* Minimal Sega Master System core for the browser (WebAssembly, freestanding).
   Z80: superzazu's core (MIT).  VDP + mapper + cartridge RAM follow the
   bundled smstest emulator; the PSG is a small SN76489 model that renders
   samples line by line.  JS drives it: load a ROM into sms_rom(), call
   sms_reset(), then sms_frame() 60 times a second and read sms_pixels()
   (256x192 RGBA) and sms_audio() (mono float samples).                    */
#include <stdint.h>
#include <stdbool.h>
#include "z80.h"

#define EXPORT __attribute__((visibility("default")))
#define MAX_ROM (4 * 1024 * 1024)
#define LINES 262
#define CYC_LINE 228
#define CLOCK 3579545.0f

void *memset(void *d, int c, unsigned long n) { uint8_t *p = d; while (n--) *p++ = (uint8_t)c; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { uint8_t *p = d; const uint8_t *q = s; while (n--) *p++ = *q++; return d; }

static uint8_t rom[MAX_ROM];
static uint32_t rom_size = 0x8000, rom_banks = 2;
static uint8_t ram[0x2000];
static uint8_t mapper[4];
static uint8_t sram[0x8000];
static uint8_t sram_dirty;
static z80 cpu;
static int cur_line;
static uint8_t vram[0x4000], cram[32], vdp_reg[16];
static uint16_t vdp_addr;
static uint8_t vdp_code, vdp_latch, vdp_first, vdp_buf, vdp_status, vdp_line_pending, line_counter;
static uint8_t pad1 = 0xFF, pause_req;
static uint32_t pixels[256 * 192];
static uint32_t frame_no;

/* ---- PSG ------------------------------------------------------------------------------- */
#define MAX_SAMPLES 2048
static float audio[MAX_SAMPLES];
static int nsamples;
static float sample_rate = 44100.0f, samples_per_line, sample_acc;
static uint16_t psg_tone[3];
static uint8_t psg_vol[4] = { 15, 15, 15, 15 }, psg_noise, psg_latch;
static float psg_cnt[4];
static uint8_t psg_out[4] = { 1, 1, 1, 1 };
static uint16_t psg_lfsr = 0x8000;
static float vol_tab[16];
static float hp_prev_in, hp_prev_out;

static void psg_write(uint8_t v)
{
    if (v & 0x80) {
        psg_latch = (v >> 4) & 7;
        uint8_t ch = psg_latch >> 1;
        if (psg_latch & 1) psg_vol[ch] = v & 15;
        else if (ch < 3) psg_tone[ch] = (psg_tone[ch] & 0x3F0) | (v & 15);
        else { psg_noise = v & 7; psg_lfsr = 0x8000; }
    } else {
        uint8_t ch = psg_latch >> 1;
        if (psg_latch & 1) psg_vol[ch] = v & 15;
        else if (ch < 3) psg_tone[ch] = (psg_tone[ch] & 15) | ((v & 0x3F) << 4);
        else { psg_noise = v & 7; psg_lfsr = 0x8000; }
    }
}

static void psg_sample(void)
{
    const float step = CLOCK / 16.0f / sample_rate;   /* PSG ticks per sample */
    float s = 0;
    for (int c = 0; c < 3; c++) {
        float per = psg_tone[c] ? (float)psg_tone[c] : 1.0f;
        psg_cnt[c] -= step;
        while (psg_cnt[c] <= 0) { psg_cnt[c] += per; psg_out[c] ^= 1; }
        if (psg_tone[c] <= 1) psg_out[c] = 1;          /* period 0/1: flat (sample playback) */
        s += (psg_out[c] ? vol_tab[psg_vol[c]] : -vol_tab[psg_vol[c]]);
    }
    {
        uint8_t r = psg_noise & 3;
        float per = r == 0 ? 16 : r == 1 ? 32 : r == 2 ? 64 : (psg_tone[2] ? psg_tone[2] : 1);
        psg_cnt[3] -= step;
        while (psg_cnt[3] <= 0) {
            psg_cnt[3] += per;
            psg_out[3] ^= 1;
            if (psg_out[3]) {                         /* shift on the rising edge */
                uint16_t fb = (psg_noise & 4) ? ((psg_lfsr & 1) ^ ((psg_lfsr >> 3) & 1)) : (psg_lfsr & 1);
                psg_lfsr = (psg_lfsr >> 1) | (fb << 15);
            }
        }
        s += (psg_lfsr & 1) ? vol_tab[psg_vol[3]] : -vol_tab[psg_vol[3]] * 0.0f;
    }
    /* DC-blocking high-pass, then a gentle overall gain */
    float o = s - hp_prev_in + 0.995f * hp_prev_out;
    hp_prev_in = s; hp_prev_out = o;
    if (nsamples < MAX_SAMPLES) audio[nsamples++] = o * 0.6f;
}

/* ---- memory -------------------------------------------------------------------------- */
static uint8_t mem_read(void *ud, uint16_t a)
{
    (void)ud;
    if (a < 0x0400) return rom[a];
    if (a < 0x4000) return rom[(mapper[1] % rom_banks) * 0x4000u + a];
    if (a < 0x8000) return rom[(mapper[2] % rom_banks) * 0x4000u + (a - 0x4000)];
    if (a < 0xC000) {
        if (mapper[0] & 0x08) return sram[((mapper[0] & 0x04) ? 0x4000 : 0) + (a - 0x8000)];
        return rom[(mapper[3] % rom_banks) * 0x4000u + (a - 0x8000)];
    }
    return ram[a & 0x1FFF];
}
static void mem_write(void *ud, uint16_t a, uint8_t v)
{
    (void)ud;
    if (a >= 0xFFFC) mapper[a - 0xFFFC] = v;
    if (a >= 0xC000) ram[a & 0x1FFF] = v;
    else if (a >= 0x8000 && (mapper[0] & 0x08)) { sram[((mapper[0] & 0x04) ? 0x4000 : 0) + (a - 0x8000)] = v; sram_dirty = 1; }
}

/* ---- VDP ----------------------------------------------------------------------------- */
static void vdp_ctrl(uint8_t v)
{
    if (!vdp_first) { vdp_latch = v; vdp_first = 1; return; }
    vdp_first = 0;
    vdp_code = v >> 6;
    vdp_addr = ((v & 0x3F) << 8) | vdp_latch;
    if (vdp_code == 0) { vdp_buf = vram[vdp_addr & 0x3FFF]; vdp_addr++; }
    else if (vdp_code == 2) vdp_reg[v & 15] = vdp_latch;
}
static void vdp_data(uint8_t v)
{
    vdp_first = 0;
    if (vdp_code == 3) cram[vdp_addr & 31] = v; else vram[vdp_addr & 0x3FFF] = v;
    vdp_addr = (vdp_addr + 1) & 0x3FFF;
    vdp_buf = v;
}
static uint8_t port_in(z80 *z, uint8_t p)
{
    (void)z;
    if (p < 0x40) return 0xFF;
    if (p < 0x80) return (p & 1) ? 0xFF : (cur_line <= 0xDA ? (uint8_t)cur_line : (uint8_t)(cur_line - 6));
    if (p < 0xC0) {
        if (p & 1) { uint8_t r = vdp_status; vdp_status = 0; vdp_line_pending = 0; vdp_first = 0; cpu.int_pending = false; return r; }
        { uint8_t r = vdp_buf; vdp_first = 0; vdp_buf = vram[vdp_addr & 0x3FFF]; vdp_addr = (vdp_addr + 1) & 0x3FFF; return r; }
    }
    if (!(p & 1)) return pad1 | 0xC0;
    return 0xFF;
}
static void port_out(z80 *z, uint8_t p, uint8_t v)
{
    (void)z;
    if (p >= 0x40 && p < 0x80) psg_write(v);
    else if (p >= 0x80 && p < 0xC0) { if (p & 1) vdp_ctrl(v); else vdp_data(v); }
}
static int irq(void)
{
    return ((vdp_status & 0x80) && (vdp_reg[1] & 0x20)) || (vdp_line_pending && (vdp_reg[0] & 0x10));
}

static uint32_t rgba(uint8_t c)
{
    uint32_t r = (c & 3) * 85, g = ((c >> 2) & 3) * 85, b = ((c >> 4) & 3) * 85;
    return 0xFF000000u | (b << 16) | (g << 8) | r;
}

static uint8_t bg_pri[256];
static void render_line(int y)
{
    uint32_t *out = pixels + y * 256;
    uint32_t back = rgba(cram[16 + (vdp_reg[7] & 15)]);
    if (!(vdp_reg[1] & 0x40)) { for (int x = 0; x < 256; x++) out[x] = 0xFF000000u; return; }
    uint16_t nt = (uint16_t)(vdp_reg[2] & 0x0E) << 10;
    uint8_t xs = vdp_reg[8], ysc = vdp_reg[9];
    for (int x = 0; x < 256; x++) {
        int ys = ((vdp_reg[0] & 0x80) && x >= 192) ? 0 : ysc;
        int xsc = ((vdp_reg[0] & 0x40) && y < 16) ? 0 : xs;
        int sy = (y + ys) % 224, sx = (x - xsc) & 255;
        uint16_t ea = nt + ((sy >> 3) * 32 + (sx >> 3)) * 2;
        uint16_t e = vram[ea] | (vram[ea + 1] << 8);
        int py = (e & 0x400) ? 7 - (sy & 7) : (sy & 7), px = (e & 0x200) ? 7 - (sx & 7) : (sx & 7);
        uint16_t ta = (e & 0x1FF) * 32 + py * 4;
        int bit = 7 - px;
        uint8_t ci = ((vram[ta] >> bit) & 1) | (((vram[ta + 1] >> bit) & 1) << 1) | (((vram[ta + 2] >> bit) & 1) << 2) | (((vram[ta + 3] >> bit) & 1) << 3);
        out[x] = rgba(cram[((e & 0x800) ? 16 : 0) + ci]);
        bg_pri[x] = (e & 0x1000) && ci;
    }
    /* sprites: at most 8 per line, lower index in front */
    uint16_t sat = (uint16_t)(vdp_reg[5] & 0x7E) << 7, st = (vdp_reg[6] & 4) ? 0x2000 : 0;
    int zoom = vdp_reg[1] & 1, sh = ((vdp_reg[1] & 2) ? 16 : 8) << zoom;
    int list[8], n = 0;
    for (int i = 0; i < 64 && n < 8; i++) {
        int sy = vram[sat + i];
        if (sy == 0xD0) break;
        sy += 1;
        if (sy > 240) sy -= 256;
        if (y >= sy && y < sy + sh) list[n++] = i;
    }
    for (int k = n - 1; k >= 0; k--) {
        int i = list[k], sy = vram[sat + i] + 1;
        if (sy > 240) sy -= 256;
        int sx = vram[sat + 128 + i * 2];
        uint16_t tile = vram[sat + 129 + i * 2];
        if (vdp_reg[1] & 2) tile &= 0xFE;
        if (vdp_reg[0] & 8) sx -= 8;
        int ty = (y - sy) >> zoom;
        uint16_t ta = st + (tile + (ty >> 3)) * 32 + (ty & 7) * 4;
        for (int tx = 0; tx < (8 << zoom); tx++) {
            int x = sx + tx;
            if (x < 0 || x > 255 || bg_pri[x]) continue;
            int bit = 7 - (tx >> zoom);
            uint8_t ci = ((vram[ta] >> bit) & 1) | (((vram[ta + 1] >> bit) & 1) << 1) | (((vram[ta + 2] >> bit) & 1) << 2) | (((vram[ta + 3] >> bit) & 1) << 3);
            if (ci) out[x] = rgba(cram[16 + ci]);
        }
    }
    if (vdp_reg[0] & 0x20) for (int x = 0; x < 8; x++) out[x] = back;
}

/* ---- API ----------------------------------------------------------------------------- */
EXPORT uint8_t *sms_rom(void) { return rom; }
EXPORT uint8_t *sms_sram(void) { return sram; }
EXPORT uint8_t *sms_ram(void) { return ram; }
EXPORT uint32_t *sms_pixels(void) { return pixels; }
EXPORT float *sms_audio(void) { return audio; }
EXPORT int sms_audio_len(void) { return nsamples; }
EXPORT int sms_sram_dirty(void) { int d = sram_dirty; sram_dirty = 0; return d; }
EXPORT void sms_set_pad(int v) { pad1 = (uint8_t)(~v & 0x3F); }   /* bits: U D L R 1 2, 1 = pressed */
EXPORT void sms_pause(void) { pause_req = 1; }
EXPORT uint32_t sms_frames(void) { return frame_no; }

EXPORT void sms_reset(int size, float rate)
{
    rom_size = (uint32_t)size;
    rom_banks = rom_size / 0x4000; if (!rom_banks) rom_banks = 1;
    sample_rate = rate > 8000 ? rate : 44100.0f;
    samples_per_line = sample_rate / (60.0f * LINES);
    sample_acc = 0;
    memset(ram, 0, sizeof ram);
    for (int i = 0; i < 0x2000; i++) ram[i] = (uint8_t)(i * 37 + 11);   /* power-on garbage */
    memset(vram, 0, sizeof vram); memset(cram, 0, sizeof cram); memset(vdp_reg, 0, sizeof vdp_reg);
    vdp_addr = 0; vdp_code = vdp_latch = vdp_first = vdp_buf = vdp_status = vdp_line_pending = line_counter = 0;
    mapper[0] = 0; mapper[1] = 0; mapper[2] = 1; mapper[3] = 2;
    { float v = 0.25f; for (int i = 0; i < 16; i++) { vol_tab[i] = i == 15 ? 0.0f : v; v *= 0.7943282f; } }   /* 2 dB steps */
    for (int i = 0; i < 4; i++) { psg_vol[i] = 15; psg_cnt[i] = 1; psg_out[i] = 1; }
    psg_tone[0] = psg_tone[1] = psg_tone[2] = 0; psg_noise = 0; psg_lfsr = 0x8000;
    hp_prev_in = hp_prev_out = 0;
    z80_init(&cpu);
    cpu.read_byte = mem_read; cpu.write_byte = mem_write;
    cpu.port_in = port_in; cpu.port_out = port_out;
    cpu.on_call = 0; cpu.on_ret = 0;
    cpu.cyc = 0;
    frame_no = 0;
    pad1 = 0xFF;
}

EXPORT void sms_frame(void)
{
    nsamples = 0;
    if (pause_req) { pause_req = 0; z80_gen_nmi(&cpu); }
    for (cur_line = 0; cur_line < LINES; cur_line++) {
        if (cur_line <= 192) {
            if (cur_line == 192) vdp_status |= 0x80;
            if (line_counter == 0) { vdp_line_pending = 1; line_counter = vdp_reg[10]; }
            else line_counter--;
        } else line_counter = vdp_reg[10];
        unsigned long target = cpu.cyc + CYC_LINE;
        while (cpu.cyc < target) {
            if (irq() && cpu.iff1) cpu.int_pending = true;
            z80_step(&cpu);
        }
        if (cur_line < 192) render_line(cur_line);
        sample_acc += samples_per_line;
        while (sample_acc >= 1.0f) { sample_acc -= 1.0f; psg_sample(); }
    }
    frame_no++;
}
