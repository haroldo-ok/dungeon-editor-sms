/* Everything a save game needs besides the level state at 0xDB00 (visited + opened bitmaps), in one
   contiguous block: the linker keeps a module's variables together in
   declaration order, so the save copies state_begin..state_end.
   new_game()/new_player() initialise all of it.                          */
#include "engine.h"
#include "game.h"

unsigned char state_begin;           /* marks the start of the saved block     */
unsigned char level, px, py, pf;     /* level, resting cell, facing (0 N,1 E,2 S,3 W) */
unsigned char hp, maxhp, mp, maxmp, plv, patk, pdef;
unsigned char items[MAX_CONS], nkeys, weapon, armor;
unsigned char quest_flags[4];           /* NPC / quest flags (content: SET, IF FLAG) */
unsigned int xp, gold;
unsigned char won, quick_mode;
/* objects: one level's are obj_start[l]..obj_start[l+1]-1 (content bank) */
unsigned char obj_type[MAX_OBJ], obj_x[MAX_OBJ], obj_y[MAX_OBJ], obj_n[MAX_OBJ], obj_stun[MAX_OBJ];
unsigned char ev_done[16];
unsigned char state_end;             /* marks the end of the saved block       */
