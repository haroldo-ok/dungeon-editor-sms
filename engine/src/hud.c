/* SMS Dungeon - the HUD (ROM bank 0): text, the screen layouts compiled from
   tools/screens.txt, live fields and the minimap.

   Every screen is a draw list (scr_ops) plus a table of where its fields sit
   (scr_fld).  Code never names a screen position: it asks fld(F_HP) and
   prints there, so moving things only means editing screens.txt.           */
#include <SMSlib.h>
#include "engine.h"
#include "core.h"
#include "game.h"

__sfr __at 0xBE VDP_DATA3;
__sfr __at 0xBF VDP_CTRL3;

unsigned char cur_screen;            /* S_* last drawn                          */
unsigned char fx, fy, fw;            /* the field found by fld()                */
unsigned char msg_shown;

/* ---- tiles and text ---------------------------------------------------------- */
void put_tile(unsigned char x, unsigned char y, unsigned int t)
{
    unsigned int a = 0x3800 + ((unsigned int)y * 32 + x) * 2;
    __asm__("di");                   /* the VBlank handler also talks to the VDP */
    VDP_CTRL3 = a & 255;
    VDP_CTRL3 = (a >> 8) | 0x40;
    VDP_DATA3 = t & 255;
    __asm__("nop"); __asm__("nop");
    VDP_DATA3 = t >> 8;
    __asm__("ei");
}

unsigned char glyph(char c)
{
    return glyph_tab[(c - 32) & 127];
}

/* prints until NUL or '|'; returns pointer to the stop character */
const char *print(unsigned char x, unsigned char y, const char *s)
{
    while (*s && *s != '|') put_tile(x++, y, T_FONT + glyph(*s++));
    return s;
}

void print_num2(unsigned char x, unsigned char y, unsigned char v)
{
    put_tile(x, y, T_FONT + glyph('0' + v / 10));
    put_tile(x + 1, y, T_FONT + glyph('0' + v % 10));
}

void print_num(unsigned char x, unsigned char y, unsigned int v, unsigned char digits)
{
    x += digits;
    while (digits--) {
        put_tile(--x, y, T_FONT + glyph('0' + v % 10));
        v /= 10;
    }
}

/* paced run of one tile from x,y (one address set) */
static void fill_run(unsigned char x, unsigned char y, unsigned char n, unsigned int t)
{
    unsigned int a = 0x3800 + ((unsigned int)y * 32 + x) * 2;
    __asm__("di");
    VDP_CTRL3 = a & 255;
    VDP_CTRL3 = (a >> 8) | 0x40;
    while (n--) {
        VDP_DATA3 = t & 255;
        __asm__("nop"); __asm__("nop"); __asm__("nop"); __asm__("nop");
        VDP_DATA3 = t >> 8;
    }
    __asm__("ei");
}

void clear_row(unsigned char y)
{
    fill_run(0, y, 32, T_BG);
}

/* ---- fields --------------------------------------------------------------------- */
/* look up field f on the current screen; 0 if this screen does not show it */
unsigned char fld(unsigned char f)
{
    const unsigned char *p = scr_fld + (cur_screen * NFIELDS + f) * 3;
    fx = p[0]; fy = p[1]; fw = p[2];
    return fx != 0xFF;
}

void clear_menu(void)                /* the menu row and its hint            */
{
    if (fld(F_U)) clear_row(fy);
    if (fld(F_W)) clear_row(fy);
}

void clear_ui(void)                  /* message box + menu rows              */
{
    msg_shown = 1;
    clear_message();
    clear_menu();
}

/* ---- messages ------------------------------------------------------------------- */
/* print one message line: stops at '|', NUL, or wraps at the last space that
   fits the box; returns where the next line starts */
static const char *print_line(unsigned char x, unsigned char y, unsigned char w, const char *s)
{
    unsigned char len = 0, cut, i;
    while (s[len] && s[len] != '|') len++;
    cut = len;
    if (len > w) {
        cut = w;
        while (cut && s[cut] != ' ') cut--;
        if (!cut) cut = w;
    }
    for (i = 0; i < cut; i++) put_tile(x + i, y, T_FONT + glyph(s[i]));
    s += cut;
    if (*s == '|' || *s == ' ') s++;
    return s;
}

/* two-line message in the box 's'; '|' forces the break, long lines wrap */
void message(const char *s)
{
    unsigned char x, y, w;
    fld(F_S);
    x = fx; y = fy; w = fw;
    clear_row(y); clear_row(y + 1);
    s = print_line(x, y, w, s);
    if (*s) print_line(x, y + 1, w, s);
    msg_shown = 1;
}

/* message k of the content (msg_tab, content bank) */
void message_id(unsigned char k)
{
    message(msg_tab[k]);
}

void clear_message(void)
{
    if (msg_shown) {
        fld(F_S);
        clear_row(fy); clear_row(fy + 1);
        msg_shown = 0;
    }
}

/* ---- screens ---------------------------------------------------------------------- */
static void frame(unsigned char x0, unsigned char y0, unsigned char x1, unsigned char y1)
{
    unsigned char i;
    put_tile(x0, y0, T_FRAME + 0);
    put_tile(x1, y0, T_FRAME + 2);
    put_tile(x0, y1, T_FRAME + 5);
    put_tile(x1, y1, T_FRAME + 7);
    for (i = x0 + 1; i < x1; i++) {
        put_tile(i, y0, T_FRAME + 1);
        put_tile(i, y1, T_FRAME + 6);
    }
    for (i = y0 + 1; i < y1; i++) {
        put_tile(x0, i, T_FRAME + 3);
        put_tile(x1, i, T_FRAME + 4);
    }
}

extern unsigned char mm_dirty;

/* draw screen s from its draw list.  Other screens are drawn over the explore
   screen (rows the same as explore's are left alone), so coming from any
   other screen the explore screen is put back first. */
void draw_screen(unsigned char s)
{
    const unsigned char *p;
    unsigned char x, y, n;
    if (s != S_EXPLORE && cur_screen != S_EXPLORE) draw_screen(S_EXPLORE);
    cur_screen = s;
    p = scr_ops + scr_op_start[s];
    for (;;) {
        switch (*p++) {
        case 1: clear_row(*p++); break;
        case 2: fill_run(p[0], p[1], p[2], T_BG); p += 3; break;
        case 3: frame(p[0], p[1], p[2], p[3]); p += 4; break;
        case 4:
            x = p[0]; y = p[1]; n = p[2]; p += 3;
            while (n--) { put_tile(x++, y, *p == ' ' ? T_BG : T_FONT + glyph(*p)); p++; }
            break;
        default:
            msg_shown = 0;
            mm_dirty = 1;
            if (fld(F_N)) {                  /* the level name, on any screen  */
                fill_run(fx, fy, fw, T_BG);
                print(fx, fy, level_name[level]);
            }
            return;
        }
    }
}

/* ---- live fields ---------------------------------------------------------------- */
static void slash_pair(unsigned char a, unsigned char b)    /* "24/24" at fx,fy */
{
    print_num2(fx, fy, a);
    put_tile(fx + 2, fy, T_FONT + glyph('/'));
    print_num2(fx + 3, fy, b);
}

void draw_status(void)               /* HP / MP / level                        */
{
    if (fld(F_H)) slash_pair(hp, maxhp);
    if (fld(F_P)) slash_pair(mp, maxmp);
    if (fld(F_L)) print_num2(fx, fy, plv);
}

void draw_items(void)                /* POT01 ETH00 ELX00                       */
{
    unsigned char i;
    if (!fld(F_I)) return;
    for (i = 0; i < NCONS; i++) {
        print(fx + i * 6, fy, cons_hud[i]);
        print_num2(fx + i * 6 + 3, fy, items[i]);
    }
}

void draw_inventory(void)            /* keys, potions, gold, level name        */
{
    if (fld(F_K)) print_num(fx, fy, nkeys, 1);
    draw_items();
    if (fld(F_G)) print_num(fx, fy, gold, 4);
    if (fld(F_N)) {
        fill_run(fx, fy, fw, T_BG);
        print(fx, fy, level_name[level]);
    }
}

void draw_explore_hud(void)
{
    draw_screen(S_EXPLORE);
    draw_status();
    draw_inventory();
}

/* whole screen to background, then the explore screen (at power on) */
void draw_static_hud(void)
{
    unsigned char y;
    for (y = 0; y < 24; y++) clear_row(y);
    cur_screen = S_EXPLORE;
    draw_explore_hud();
}

/* ---- minimap -----------------------------------------------------------------------
   MM_W x MM_H cells around you, north up, one tile per cell.  Like the automap
   it shows cells you have visited and the walls next to them.  The 9 tiles
   are recoloured for each texture set (minimap_tiles, on level change).     */
unsigned char mm_dirty, mm_x, mm_y, mm_f;

static unsigned char seen(unsigned char x, unsigned char y)
{
    unsigned char i = (y << 4) | x;
    return VISITED(level)[i >> 3] & (1 << (i & 7));
}

static unsigned int mm_cell(signed char x, signed char y)
{
    unsigned char m;
    if ((unsigned char)x > 15 || (unsigned char)y > 15) return T_BG;
    m = map_ram[(y << 4) | x];
    if (m < 16) return seen(x, y) ? mm_tile[1] : T_BG;
    if (!((x > 0 && seen(x - 1, y)) || (x < 15 && seen(x + 1, y)) ||
          (y > 0 && seen(x, y - 1)) || (y < 15 && seen(x, y + 1)))) return T_BG;
    if (m == M_DOOR) return mm_tile[2];
    if (m == M_LOCKED) return mm_tile[3];
    if (m == M_STAIRS) return mm_tile[4];
    return mm_tile[0];
}

void minimap_update(void)
{
#if MM_W
    unsigned char r, c;
    unsigned int t[MM_W];
    if (!scr_mm[cur_screen]) return;
    if (!mm_dirty && px == mm_x && py == mm_y && pf == mm_f) return;
    mm_dirty = 0; mm_x = px; mm_y = py; mm_f = pf;
    for (r = 0; r < MM_H; r++) {
        signed char wy = (signed char)py - MM_H / 2 + r;
        unsigned int a = 0x3800 + ((unsigned int)(MM_Y + r) * 32 + MM_X) * 2;
        for (c = 0; c < MM_W; c++) {
            signed char wx = (signed char)px - MM_W / 2 + c;
            t[c] = (wx == (signed char)px && wy == (signed char)py) ? mm_tile[5 + pf] : mm_cell(wx, wy);
        }
        __asm__("di");
        VDP_CTRL3 = a & 255;
        VDP_CTRL3 = (a >> 8) | 0x40;
        for (c = 0; c < MM_W; c++) {
            VDP_DATA3 = t[c] & 255;
            __asm__("nop"); __asm__("nop"); __asm__("nop"); __asm__("nop");
            VDP_DATA3 = t[c] >> 8;
        }
        __asm__("ei");
    }
#endif
}

/* upload texture set t's minimap tiles (the data bank must be in slot 2) */
void minimap_tiles(unsigned char t)
{
    const unsigned char *src = (const unsigned char *)MMT_DATA + t * 288;
    unsigned char i, j;
    for (i = 0; i < 9; i++) {
        unsigned int a = mm_tile[i] * 32;
        __asm__("di");
        VDP_CTRL3 = a & 255;
        VDP_CTRL3 = (a >> 8) | 0x40;
        for (j = 0; j < 32; j++) {
            VDP_DATA3 = *src++;
            __asm__("nop"); __asm__("nop"); __asm__("nop"); __asm__("nop");
        }
        __asm__("ei");
    }
    mm_dirty = 1;
}


/* ---- palettes and the title picture ------------------------------------------
   Palettes live in the content bank (pal_tab: 8 x 16 colours); each level and
   the title pick one.  CRAM writes are paced so they are safe with the display
   on, and di-guarded against the VBlank handler's use of the VDP latch.     */
void set_palette(unsigned char p)
{
    const unsigned char *c = pal_tab + (p << 4);
    unsigned char i;
    __asm__("di");
    VDP_CTRL3 = 0x00;
    VDP_CTRL3 = 0xC0;                        /* CRAM 0: background, then sprites  */
    for (i = 0; i < 32; i++) {
        VDP_DATA3 = c[i & 15];
        __asm__("nop"); __asm__("nop"); __asm__("nop"); __asm__("nop");
    }
    __asm__("ei");
}

/* the HUD tiles (background, font, frame, arrow) from the data bank */
void load_hud_tiles(void)
{
    MAP_SLOT2(DATA_BANK);
    __asm__("di");
    SMS_loadTiles((const void *)HUD_DATA, T_BG, HUD_TILES * 32);
    __asm__("ei");
    CONTENT_ON();
}

/* a full-screen title picture (TITLE_BANK): tile count, palette, name table,
   tiles.  It uses only the view buffers' tiles (0..383), so the HUD's stay. */
void show_title_picture(void)
{
    const unsigned char *b = (const unsigned char *)LOGO_RLE;
    unsigned int n;
    unsigned char i;
    SMS_displayOff();
    MAP_SLOT2(TITLE_BANK);
    n = b[0] | (b[1] << 8);
    __asm__("di");
    SMS_loadTiles(b + 18 + 1536, 0, n * 32);
    SMS_loadTileMap(0, 0, b + 18, 1536);
    VDP_CTRL3 = 0x00;
    VDP_CTRL3 = 0xC0;
    for (i = 0; i < 16; i++) VDP_DATA3 = b[2 + i];
    __asm__("ei");
    CONTENT_ON();
    SMS_displayOn();
}
