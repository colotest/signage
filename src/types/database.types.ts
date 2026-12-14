// Hand-written to match supabase/migrations/0001_init.sql.
// Once the Supabase project exists, regenerate with:
//   npx supabase gen types typescript --project-id <ref> > src/types/database.types.ts
// and this file can be replaced outright — the shape below matches what that
// command produces, so nothing else in the app needs to change.

// "page" is a built-in, code-rendered slide — see src/components/screenPages.
export type MediaType = "image" | "video" | "pdf" | "page";
export type FitMode = "contain" | "cover";
// Where a Snow Globe addition has got to (0058).
export type SnowGlobeAdditionStatus = "pending" | "working" | "ready" | "applied" | "declined" | "failed" | "discarded";
// Degrees the screen is physically mounted rotated counterclockwise from
// upright landscape — the only four quarter-turns a TV can actually sit at.
export type ScreenRotation = 0 | 90 | 180 | 270;
// What shows wherever media doesn't cover the screen — letterbox bars, the
// clock page's face, the QR placeholder.
export type ScreenBackground = "black" | "white";
// How one slide gives way to the next — see 0017_screen_transition.sql.
export type ScreenTransition = "cut" | "dip" | "crossfade" | "slide";
// How long that transition runs — the player maps these to milliseconds.
export type ScreenTransitionSpeed = "fast" | "normal" | "slow";
// Which edge a sliding transition enters from — see 0021.
export type ScreenSlideDirection = "right" | "left" | "top" | "bottom";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      screens: {
        Row: {
          id: number;
          name: string;
          fit_mode: FitMode;
          rotation: ScreenRotation;
          background: ScreenBackground;
          transition: ScreenTransition;
          transition_speed: ScreenTransitionSpeed;
          slide_direction: ScreenSlideDirection;
          live_setup_id: string | null;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: number;
          name?: string;
          fit_mode?: FitMode;
          rotation?: ScreenRotation;
          background?: ScreenBackground;
          transition?: ScreenTransition;
          transition_speed?: ScreenTransitionSpeed;
          slide_direction?: ScreenSlideDirection;
          live_setup_id?: string | null;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: number;
          name?: string;
          fit_mode?: FitMode;
          rotation?: ScreenRotation;
          background?: ScreenBackground;
          transition?: ScreenTransition;
          transition_speed?: ScreenTransitionSpeed;
          slide_direction?: ScreenSlideDirection;
          live_setup_id?: string | null;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      // Kultur Poster text set by hand, by Wix event (0050).
      snow_globe_additions: {
        Row: {
          id: string;
          globe_id: string;
          source_id: string | null;
          source_name: string;
          request: string | null;
          status: SnowGlobeAdditionStatus;
          note: string | null;
          prompt: string | null;
          base_path: string | null;
          base_mime: string | null;
          base_width: number | null;
          base_height: number | null;
          result_path: string | null;
          result_width: number | null;
          result_height: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          globe_id: string;
          source_id?: string | null;
          source_name: string;
          request?: string | null;
          status?: SnowGlobeAdditionStatus;
          note?: string | null;
          prompt?: string | null;
          base_path?: string | null;
          base_mime?: string | null;
          base_width?: number | null;
          base_height?: number | null;
          result_path?: string | null;
          result_width?: number | null;
          result_height?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          globe_id?: string;
          source_id?: string | null;
          source_name?: string;
          request?: string | null;
          status?: SnowGlobeAdditionStatus;
          note?: string | null;
          prompt?: string | null;
          base_path?: string | null;
          base_mime?: string | null;
          base_width?: number | null;
          base_height?: number | null;
          result_path?: string | null;
          result_width?: number | null;
          result_height?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      posters: {
        Row: {
          id: string;
          link_url: string | null;
          starts_at: string | null;
          folder_id: string | null;
          name: string;
          source_key: string | null;
          source_hash: string | null;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          link_url?: string | null;
          starts_at?: string | null;
          folder_id?: string | null;
          name: string;
          source_key?: string | null;
          source_hash?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          link_url?: string | null;
          starts_at?: string | null;
          folder_id?: string | null;
          name?: string;
          source_key?: string | null;
          source_hash?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      kultur_poster_texts: {
        Row: {
          event_id: string;
          kicker: string | null;
          headline: string | null;
          subtitle: string | null;
          date_lines: string[] | null;
          ticket_url: string | null;
          image_path: string | null;
          image_width: number | null;
          image_height: number | null;
          badge: string | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          event_id: string;
          kicker?: string | null;
          headline?: string | null;
          subtitle?: string | null;
          date_lines?: string[] | null;
          ticket_url?: string | null;
          image_path?: string | null;
          image_width?: number | null;
          image_height?: number | null;
          badge?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          event_id?: string;
          kicker?: string | null;
          headline?: string | null;
          subtitle?: string | null;
          date_lines?: string[] | null;
          ticket_url?: string | null;
          image_path?: string | null;
          image_width?: number | null;
          image_height?: number | null;
          badge?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      folders: {
        Row: {
          id: string;
          parent_id: string | null;
          name: string;
          created_at: string;
          // Who made it (0028).
          created_by: string | null;
          // Roles allowed to edit it besides its owner; empty = anyone (0032).
          edit_role_ids: string[];
          // What fills it on its own, if anything: "kultur_poster" (0049).
          feed: string | null;
        };
        Insert: {
          id?: string;
          parent_id?: string | null;
          name: string;
          created_at?: string;
          created_by?: string | null;
          edit_role_ids?: string[];
          feed?: string | null;
        };
        Update: {
          id?: string;
          parent_id?: string | null;
          name?: string;
          created_at?: string;
          created_by?: string | null;
          edit_role_ids?: string[];
          feed?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "folders_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "folders";
            referencedColumns: ["id"];
          },
        ];
      };
      folder_upload_links: {
        Row: {
          folder_id: string;
          token: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          folder_id: string;
          token: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          folder_id?: string;
          token?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "folder_upload_links_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: true;
            referencedRelation: "folders";
            referencedColumns: ["id"];
          },
        ];
      };
      media_items: {
        Row: {
          id: string;
          folder_id: string | null;
          name: string;
          storage_path: string;
          media_type: MediaType;
          mime_type: string;
          size_bytes: number | null;
          width: number | null;
          height: number | null;
          duration_seconds: number | null;
          deck_id: string | null;
          deck_position: number | null;
          created_at: string;
          // Who added it (0027): a signed-in user, or an upload link.
          uploaded_by: string | null;
          uploaded_via_link: boolean;
          // The folder whose upload link it came in through (0028).
          upload_link_folder_id: string | null;
          // Roles allowed to edit it besides its owner; empty = anyone (0032).
          edit_role_ids: string[];
          // The Poster it belongs to and which of its images it is (0051).
          poster_id: string | null;
          poster_part: "screen" | "newsletter" | null;
          // The address the Website page shows (0055); null on everything else.
          page_url: string | null;
          // The Snow Globe's own picture, in the media bucket (0056); null
          // for its gingerbread house, and on everything else.
          page_image_path: string | null;
          // The library picture the Snow Globe shows (0057), linked so a
          // Replace of it reaches the screens; it outranks page_image_path.
          page_media_id: string | null;
          // The Snow Globe's inbox folder and whether it takes additions
          // without asking (0058).
          page_inbox_folder_id: string | null;
          page_auto_apply: boolean;
        };
        Insert: {
          id?: string;
          folder_id?: string | null;
          name: string;
          storage_path: string;
          media_type: MediaType;
          mime_type: string;
          size_bytes?: number | null;
          width?: number | null;
          height?: number | null;
          duration_seconds?: number | null;
          deck_id?: string | null;
          deck_position?: number | null;
          created_at?: string;
          uploaded_by?: string | null;
          uploaded_via_link?: boolean;
          upload_link_folder_id?: string | null;
          edit_role_ids?: string[];
          poster_id?: string | null;
          poster_part?: "screen" | "newsletter" | null;
          page_url?: string | null;
          page_image_path?: string | null;
          page_media_id?: string | null;
          page_inbox_folder_id?: string | null;
          page_auto_apply?: boolean;
        };
        Update: {
          id?: string;
          folder_id?: string | null;
          name?: string;
          storage_path?: string;
          media_type?: MediaType;
          mime_type?: string;
          size_bytes?: number | null;
          width?: number | null;
          height?: number | null;
          duration_seconds?: number | null;
          deck_id?: string | null;
          deck_position?: number | null;
          created_at?: string;
          uploaded_by?: string | null;
          uploaded_via_link?: boolean;
          upload_link_folder_id?: string | null;
          edit_role_ids?: string[];
          poster_id?: string | null;
          poster_part?: "screen" | "newsletter" | null;
          page_url?: string | null;
          page_image_path?: string | null;
          page_media_id?: string | null;
          page_inbox_folder_id?: string | null;
          page_auto_apply?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "media_items_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: false;
            referencedRelation: "folders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "media_items_deck_id_fkey";
            columns: ["deck_id"];
            isOneToOne: false;
            referencedRelation: "decks";
            referencedColumns: ["id"];
          },
        ];
      };
      decks: {
        Row: {
          id: string;
          folder_id: string | null;
          name: string;
          storage_path: string;
          mime_type: string;
          size_bytes: number | null;
          page_count: number;
          created_at: string;
          // Who added it (0027): a signed-in user, or an upload link.
          uploaded_by: string | null;
          uploaded_via_link: boolean;
          // The folder whose upload link it came in through (0028).
          upload_link_folder_id: string | null;
          // Roles allowed to edit it besides its owner; empty = anyone (0032).
          edit_role_ids: string[];
          // What a feed made it from, and a hash of what went in (0049).
          source_key: string | null;
          source_hash: string | null;
          // The Poster it belongs to (0051), if one.
          poster_id: string | null;
        };
        Insert: {
          id?: string;
          folder_id?: string | null;
          name: string;
          storage_path: string;
          mime_type?: string;
          size_bytes?: number | null;
          page_count?: number;
          created_at?: string;
          uploaded_by?: string | null;
          uploaded_via_link?: boolean;
          upload_link_folder_id?: string | null;
          edit_role_ids?: string[];
          source_key?: string | null;
          source_hash?: string | null;
          poster_id?: string | null;
        };
        Update: {
          id?: string;
          folder_id?: string | null;
          name?: string;
          storage_path?: string;
          mime_type?: string;
          size_bytes?: number | null;
          page_count?: number;
          created_at?: string;
          uploaded_by?: string | null;
          uploaded_via_link?: boolean;
          upload_link_folder_id?: string | null;
          edit_role_ids?: string[];
          source_key?: string | null;
          source_hash?: string | null;
          poster_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "decks_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: false;
            referencedRelation: "folders";
            referencedColumns: ["id"];
          },
        ];
      };
      playlist_items: {
        Row: {
          id: string;
          screen_id: number;
          media_item_id: string;
          position: number;
          duration_seconds: number;
          fit_mode: FitMode;
          created_at: string;
        };
        Insert: {
          id?: string;
          screen_id: number;
          media_item_id: string;
          position: number;
          duration_seconds?: number;
          fit_mode?: FitMode;
          created_at?: string;
        };
        Update: {
          id?: string;
          screen_id?: number;
          media_item_id?: string;
          position?: number;
          duration_seconds?: number;
          fit_mode?: FitMode;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "playlist_items_screen_id_fkey";
            columns: ["screen_id"];
            isOneToOne: false;
            referencedRelation: "screens";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "playlist_items_media_item_id_fkey";
            columns: ["media_item_id"];
            isOneToOne: false;
            referencedRelation: "media_items";
            referencedColumns: ["id"];
          },
        ];
      };
      playlists: {
        Row: {
          id: string;
          name: string;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          name?: string;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          position?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      playlist_entries: {
        Row: {
          id: string;
          playlist_id: string;
          media_item_id: string;
          position: number;
          duration_seconds: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          playlist_id: string;
          media_item_id: string;
          position: number;
          duration_seconds?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          playlist_id?: string;
          media_item_id?: string;
          position?: number;
          duration_seconds?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "playlist_entries_playlist_id_fkey";
            columns: ["playlist_id"];
            isOneToOne: false;
            referencedRelation: "playlists";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "playlist_entries_media_item_id_fkey";
            columns: ["media_item_id"];
            isOneToOne: false;
            referencedRelation: "media_items";
            referencedColumns: ["id"];
          },
        ];
      };
      scheduled_playbacks: {
        Row: {
          id: string;
          screen_id: number;
          playlist_id: string;
          run_at: string;
          // End of the window this timer reserves its screen for (0022).
          ends_at: string;
          // Set once it has fired; kept until ends_at so the reservation holds.
          fired_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          screen_id: number;
          playlist_id: string;
          run_at: string;
          ends_at: string;
          fired_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          screen_id?: number;
          playlist_id?: string;
          run_at?: string;
          ends_at?: string;
          fired_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "scheduled_playbacks_screen_id_fkey";
            columns: ["screen_id"];
            isOneToOne: false;
            referencedRelation: "screens";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scheduled_playbacks_playlist_id_fkey";
            columns: ["playlist_id"];
            isOneToOne: false;
            referencedRelation: "playlists";
            referencedColumns: ["id"];
          },
        ];
      };
      // The Events page's events (0033).
      events: {
        Row: {
          id: string;
          title: string | null;
          description: string | null;
          event_type: string | null;
          pax: number | null;
          customer: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          contact_email: string | null;
          lead_id: string | null;
          lead_ids: string[];
          starts_at: string | null;
          ends_at: string | null;
          created_by: string | null;
          created_at: string;
          archived_at: string | null;
          starts_time_set: boolean;
          ends_time_set: boolean;
          map_pins: Json;
          map_areas: Json;
          checklist_emails: Json;
          checklist: Json;
          handover: Json;
        };
        Insert: {
          id?: string;
          title?: string | null;
          description?: string | null;
          event_type?: string | null;
          pax?: number | null;
          customer?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contact_email?: string | null;
          lead_id?: string | null;
          lead_ids?: string[];
          starts_at?: string | null;
          ends_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          archived_at?: string | null;
          starts_time_set?: boolean;
          ends_time_set?: boolean;
          map_pins?: Json;
          map_areas?: Json;
          checklist_emails?: Json;
          checklist?: Json;
          handover?: Json;
        };
        Update: {
          id?: string;
          title?: string | null;
          description?: string | null;
          event_type?: string | null;
          pax?: number | null;
          customer?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          contact_email?: string | null;
          lead_id?: string | null;
          lead_ids?: string[];
          starts_at?: string | null;
          ends_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          archived_at?: string | null;
          starts_time_set?: boolean;
          ends_time_set?: boolean;
          map_pins?: Json;
          map_areas?: Json;
          checklist_emails?: Json;
          checklist?: Json;
          handover?: Json;
        };
        Relationships: [];
      };
      users: {
        Row: {
          id: string;
          email: string;
          password_hash: string;
          // Unused since roles (0032); kept until a later migration drops it.
          role: string;
          // Can do everything, and counts as holding every role (0032).
          is_super_admin: boolean;
          nickname: string | null;
          created_at: string;
          // When the password last changed; older sessions are turned away (0042).
          password_changed_at: string | null;
        };
        Insert: {
          id?: string;
          email: string;
          password_hash: string;
          role?: string;
          is_super_admin?: boolean;
          nickname?: string | null;
          created_at?: string;
          password_changed_at?: string | null;
        };
        Update: {
          id?: string;
          email?: string;
          password_hash?: string;
          role?: string;
          is_super_admin?: boolean;
          nickname?: string | null;
          created_at?: string;
          password_changed_at?: string | null;
        };
        Relationships: [];
      };
      signup_invites: {
        Row: {
          token_hash: string;
          created_by: string | null;
          created_at: string;
          expires_at: string;
          used_at: string | null;
          used_by: string | null;
          nickname: string | null;
          role_ids: string[];
          // Who it was emailed to, if anyone (0042).
          email: string | null;
        };
        Insert: {
          token_hash: string;
          created_by?: string | null;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
          nickname?: string | null;
          role_ids?: string[];
          email?: string | null;
        };
        Update: {
          token_hash?: string;
          created_by?: string | null;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
          nickname?: string | null;
          role_ids?: string[];
          email?: string | null;
        };
        Relationships: [];
      };
      // "Forgot password?" links, by their token's sha256 (0042).
      password_resets: {
        Row: {
          token_hash: string;
          user_id: string;
          created_at: string;
          expires_at: string;
          used_at: string | null;
        };
        Insert: {
          token_hash: string;
          user_id: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
        };
        Update: {
          token_hash?: string;
          user_id?: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
        };
        Relationships: [];
      };
      // Changes of login email waiting on the link sent to the new address (0042).
      email_changes: {
        Row: {
          token_hash: string;
          user_id: string;
          new_email: string;
          created_at: string;
          expires_at: string;
          used_at: string | null;
        };
        Insert: {
          token_hash: string;
          user_id: string;
          new_email: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
        };
        Update: {
          token_hash?: string;
          user_id?: string;
          new_email?: string;
          created_at?: string;
          expires_at?: string;
          used_at?: string | null;
        };
        Relationships: [];
      };
      activity_log: {
        Row: {
          id: number;
          user_id: string | null;
          user_email: string;
          action: string;
          target: string | null;
          summary: string;
          created_at: string;
        };
        Insert: {
          user_id?: string | null;
          user_email: string;
          action: string;
          target?: string | null;
          summary: string;
          created_at?: string;
        };
        Update: {
          user_id?: string | null;
          user_email?: string;
          action?: string;
          target?: string | null;
          summary?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      // Written only through report_screen_status/report_screen_offline
      // (see 0025_screen_status.sql).
      screen_status: {
        Row: {
          screen_id: number;
          session_id: string;
          media_item_id: string | null;
          paused: boolean;
          position_ms: number | null;
          viewport_width: number | null;
          viewport_height: number | null;
          last_seen_at: string;
          disconnected_at: string | null;
        };
        Insert: {
          screen_id: number;
          session_id: string;
          media_item_id?: string | null;
          paused?: boolean;
          position_ms?: number | null;
          viewport_width?: number | null;
          viewport_height?: number | null;
          last_seen_at?: string;
          disconnected_at?: string | null;
        };
        Update: {
          screen_id?: number;
          session_id?: string;
          media_item_id?: string | null;
          paused?: boolean;
          position_ms?: number | null;
          viewport_width?: number | null;
          viewport_height?: number | null;
          last_seen_at?: string;
          disconnected_at?: string | null;
        };
        Relationships: [];
      };
      screen_groups: {
        Row: {
          id: string;
          name: string;
          grid_rows: number;
          grid_cols: number;
          fit_mode: FitMode;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          name?: string;
          grid_rows?: number;
          grid_cols?: number;
          fit_mode?: FitMode;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          grid_rows?: number;
          grid_cols?: number;
          fit_mode?: FitMode;
          position?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      screen_group_members: {
        Row: {
          group_id: string;
          screen_id: number;
          slot: number;
          created_at: string;
        };
        Insert: {
          group_id: string;
          screen_id: number;
          slot: number;
          created_at?: string;
        };
        Update: {
          group_id?: string;
          screen_id?: number;
          slot?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      // A screen's or a group's playback setup — see 0030.
      setups: {
        Row: {
          id: string;
          screen_id: number | null;
          group_id: string | null;
          background: ScreenBackground;
          transition: ScreenTransition;
          transition_speed: ScreenTransitionSpeed;
          slide_direction: ScreenSlideDirection;
          committed_at: string | null;
        };
        Insert: {
          id?: string;
          screen_id?: number | null;
          group_id?: string | null;
          background?: ScreenBackground;
          transition?: ScreenTransition;
          transition_speed?: ScreenTransitionSpeed;
          slide_direction?: ScreenSlideDirection;
          committed_at?: string | null;
        };
        Update: {
          id?: string;
          screen_id?: number | null;
          group_id?: string | null;
          background?: ScreenBackground;
          transition?: ScreenTransition;
          transition_speed?: ScreenTransitionSpeed;
          slide_direction?: ScreenSlideDirection;
          committed_at?: string | null;
        };
        Relationships: [];
      };
      setup_items: {
        Row: {
          id: string;
          setup_id: string;
          media_item_id: string;
          position: number;
          duration_seconds: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          setup_id: string;
          media_item_id: string;
          position: number;
          duration_seconds?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          setup_id?: string;
          media_item_id?: string;
          position?: number;
          duration_seconds?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "setup_items_media_item_id_fkey";
            columns: ["media_item_id"];
            isOneToOne: false;
            referencedRelation: "media_items";
            referencedColumns: ["id"];
          },
        ];
      };
      // The Datenraum's picture collection (0048).
      datenraum_gallery: {
        Row: {
          id: string;
          media_item_id: string;
          tags: string[];
          event_name: string | null;
          taken_on: string | null;
          position: number;
          added_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          media_item_id: string;
          tags?: string[];
          event_name?: string | null;
          taken_on?: string | null;
          position?: number;
          added_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          media_item_id?: string;
          tags?: string[];
          event_name?: string | null;
          taken_on?: string | null;
          position?: number;
          added_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "datenraum_gallery_media_item_id_fkey";
            columns: ["media_item_id"];
            isOneToOne: true;
            referencedRelation: "media_items";
            referencedColumns: ["id"];
          },
        ];
      };
      roles: {
        Row: {
          id: string;
          name: string;
          color: string;
          // See RoleAccess in src/lib/auth/access.ts.
          access: Json;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          color: string;
          access?: Json;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          color?: string;
          access?: Json;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          user_id: string;
          role_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          role_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          role_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      screen_status_live: {
        Row: {
          screen_id: number;
          media_item_id: string | null;
          paused: boolean;
          disconnected: boolean;
          age_ms: number;
          position_ms: number | null;
          viewport_width: number | null;
          viewport_height: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      reorder_playlist_items: {
        Args: { p_screen_id: number; p_ids: string[] };
        Returns: undefined;
      };
      assign_media_to_screen: {
        Args: { p_screen_id: number; p_media_ids: string[] };
        Returns: undefined;
      };
      next_free_screen_id: {
        Args: Record<string, never>;
        Returns: number;
      };
      reorder_screens: {
        Args: { p_ids: number[] };
        Returns: undefined;
      };
      reorder_playlists: {
        Args: { p_ids: string[] };
        Returns: undefined;
      };
      reorder_playlist_entries: {
        Args: { p_playlist_id: string; p_ids: string[] };
        Returns: undefined;
      };
      add_media_to_playlist: {
        Args: { p_playlist_id: string; p_media_ids: string[] };
        Returns: undefined;
      };
      run_due_scheduled_playbacks: {
        Args: Record<string, never>;
        Returns: number;
      };
      commit_setup: {
        Args: { p_setup_id: string };
        Returns: undefined;
      };
      reorder_setup_items: {
        Args: { p_setup_id: string; p_ids: string[] };
        Returns: undefined;
      };
      reorder_dashboard: {
        Args: { p_keys: string[] };
        Returns: undefined;
      };
      move_group_member: {
        Args: { p_group_id: string; p_screen_id: number; p_slot: number };
        Returns: undefined;
      };
      log_activity: {
        Args: { p_user_id: string; p_user_email: string; p_action: string; p_target: string | null; p_summary: string };
        Returns: undefined;
      };
      report_screen_status: {
        Args: {
          p_screen_id: number;
          p_session_id: string;
          p_media_item_id: string | null;
          p_paused: boolean;
          p_position_ms?: number | null;
        };
        Returns: undefined;
      };
      report_screen_viewport: {
        Args: { p_screen_id: number; p_session_id: string; p_width: number; p_height: number };
        Returns: undefined;
      };
      report_screen_offline: {
        Args: { p_screen_id: number; p_session_id: string };
        Returns: undefined;
      };
      delete_role: {
        Args: { p_role_id: string };
        Returns: undefined;
      };
      redeem_signup_invite: {
        Args: { p_token_hash: string; p_email: string; p_password_hash: string };
        Returns: string | null;
      };
      redeem_password_reset: {
        Args: { p_token_hash: string; p_password_hash: string };
        Returns: string | null;
      };
      confirm_email_change: {
        Args: { p_token_hash: string };
        Returns: string | null;
      };
      server_now: {
        Args: Record<string, never>;
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
