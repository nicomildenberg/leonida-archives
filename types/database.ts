export type AspectRatio = "wide" | "square" | "portrait";

export interface Photo {
  id: string;
  image_url: string;
  title: string;
  location: string | null;
  caption: string | null;
  aspect_ratio: AspectRatio;
  is_hero: boolean;
  width: number | null;
  height: number | null;
  ai_score: number;
  views_count: number;
  series_tag: string | null;
  created_at: string;
}

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      photos: {
        Row: {
          ai_score: number;
          aspect_ratio: string;
          caption: string | null;
          created_at: string;
          height: number | null;
          id: string;
          image_url: string;
          is_hero: boolean;
          location: string | null;
          series_tag: string | null;
          title: string;
          views_count: number;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          ai_score?: number;
          aspect_ratio?: string;
          caption?: string | null;
          created_at?: string;
          height?: number | null;
          id?: string;
          image_url: string;
          is_hero?: boolean;
          location?: string | null;
          series_tag?: string | null;
          title?: string;
          views_count?: number;
          width?: number | null;
        };
        Update: {
          ai_score?: number;
          aspect_ratio?: string;
          caption?: string | null;
          created_at?: string;
          height?: number | null;
          id?: string;
          image_url?: string;
          is_hero?: boolean;
          location?: string | null;
          series_tag?: string | null;
          title?: string;
          views_count?: number;
          width?: number | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      increment_photo_views: {
        Args: { photo_id: string };
        Returns: undefined;
      };
      set_hero_photo: {
        Args: { target_photo_id: string };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
