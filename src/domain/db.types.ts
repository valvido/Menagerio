export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      access_codes: {
        Row: {
          doc: Json
          reservation_resource_id: string
          resource_id: string
          smart_lock_resource_id: string
          status: string
          valid_from: string
          valid_until: string
        }
        Insert: {
          doc: Json
          reservation_resource_id: string
          resource_id: string
          smart_lock_resource_id: string
          status: string
          valid_from: string
          valid_until: string
        }
        Update: {
          doc?: Json
          reservation_resource_id?: string
          resource_id?: string
          smart_lock_resource_id?: string
          status?: string
          valid_from?: string
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_codes_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "access_codes_smart_lock_resource_id_fkey"
            columns: ["smart_lock_resource_id"]
            isOneToOne: false
            referencedRelation: "smart_locks"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      cleaning_and_repairs: {
        Row: {
          department: string
          doc: Json
          job_id: number
          reservation_resource_id: string | null
          scheduled_date: string | null
          status: string
          unit_resource_id: string
        }
        Insert: {
          department: string
          doc: Json
          job_id: number
          reservation_resource_id?: string | null
          scheduled_date?: string | null
          status: string
          unit_resource_id: string
        }
        Update: {
          department?: string
          doc?: Json
          job_id?: number
          reservation_resource_id?: string | null
          scheduled_date?: string | null
          status?: string
          unit_resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleaning_and_repairs_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
          {
            foreignKeyName: "cleaning_and_repairs_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      conversations: {
        Row: {
          doc: Json
          has_unread_messages: boolean
          id: string
          latest_activity_at: string
          reservation_resource_id: string
          type: string
        }
        Insert: {
          doc: Json
          has_unread_messages: boolean
          id: string
          latest_activity_at: string
          reservation_resource_id: string
          type: string
        }
        Update: {
          doc?: Json
          has_unread_messages?: boolean
          id?: string
          latest_activity_at?: string
          reservation_resource_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_reservation_resource_id_fkey"
            columns: ["reservation_resource_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      emails: {
        Row: {
          doc: Json
          id: string
          mailbox: string
          received_at: string
          subject: string
        }
        Insert: {
          doc: Json
          id: string
          mailbox: string
          received_at: string
          subject: string
        }
        Update: {
          doc?: Json
          id?: string
          mailbox?: string
          received_at?: string
          subject?: string
        }
        Relationships: []
      }
      knowledge: {
        Row: {
          ai_eligible: boolean
          doc: Json
          resource_id: string
          status: string
          title: string
        }
        Insert: {
          ai_eligible: boolean
          doc: Json
          resource_id: string
          status: string
          title: string
        }
        Update: {
          ai_eligible?: boolean
          doc?: Json
          resource_id?: string
          status?: string
          title?: string
        }
        Relationships: []
      }
      people: {
        Row: {
          doc: Json
          id: string
          name: string
          parent_id: string | null
          status: string
          type: string
        }
        Insert: {
          doc: Json
          id: string
          name: string
          parent_id?: string | null
          status: string
          type: string
        }
        Update: {
          doc?: Json
          id?: string
          name?: string
          parent_id?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          doc: Json
          id_reference: string
          layer: string
          parent_pms_id: string | null
          pms_id: string
          resource_id: string
        }
        Insert: {
          doc: Json
          id_reference: string
          layer: string
          parent_pms_id?: string | null
          pms_id: string
          resource_id: string
        }
        Update: {
          doc?: Json
          id_reference?: string
          layer?: string
          parent_pms_id?: string | null
          pms_id?: string
          resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_parent_pms_id_fkey"
            columns: ["parent_pms_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["pms_id"]
          },
        ]
      }
      reservations: {
        Row: {
          arrival_date: string
          channel_name: string
          channel_reservation_id: string
          departure_date: string
          doc: Json
          external_id: string
          guest_full_name: string
          guest_last_name: string
          lifecycle_state: string
          payment_state: string
          resource_id: string
          unit_resource_id: string
        }
        Insert: {
          arrival_date: string
          channel_name: string
          channel_reservation_id: string
          departure_date: string
          doc: Json
          external_id: string
          guest_full_name: string
          guest_last_name: string
          lifecycle_state: string
          payment_state: string
          resource_id: string
          unit_resource_id: string
        }
        Update: {
          arrival_date?: string
          channel_name?: string
          channel_reservation_id?: string
          departure_date?: string
          doc?: Json
          external_id?: string
          guest_full_name?: string
          guest_last_name?: string
          lifecycle_state?: string
          payment_state?: string
          resource_id?: string
          unit_resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_unit_resource_id_fkey"
            columns: ["unit_resource_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["resource_id"]
          },
        ]
      }
      smart_locks: {
        Row: {
          battery_level: number | null
          doc: Json
          name: string
          provider: string
          resource_id: string
          status: string
        }
        Insert: {
          battery_level?: number | null
          doc: Json
          name: string
          provider: string
          resource_id: string
          status: string
        }
        Update: {
          battery_level?: number | null
          doc?: Json
          name?: string
          provider?: string
          resource_id?: string
          status?: string
        }
        Relationships: []
      }
      units: {
        Row: {
          doc: Json
          id_reference: string
          name: string
          parent_pms_id: string
          pms_id: string
          resource_id: string
        }
        Insert: {
          doc: Json
          id_reference: string
          name: string
          parent_pms_id: string
          pms_id: string
          resource_id: string
        }
        Update: {
          doc?: Json
          id_reference?: string
          name?: string
          parent_pms_id?: string
          pms_id?: string
          resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_parent_pms_id_fkey"
            columns: ["parent_pms_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["pms_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

