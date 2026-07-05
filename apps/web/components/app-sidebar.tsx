"use client";

import { useState } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuAction,
  SidebarRail,
} from "@/components/ui/sidebar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, MessageSquare, Plus, Settings2, Sparkles, Trash2 } from "lucide-react";
import { Workspace } from "@/backend/types";

type AppSidebarProps = {
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  workspaces: Workspace[];
  setWorkspaces: React.Dispatch<React.SetStateAction<Workspace[]>>;
};

export function AppSidebar({
  activeWorkspaceId,
  onSelectWorkspace,
  workspaces,
  setWorkspaces,
}: AppSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [newWsUrl, setNewWsUrl] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleCreate = async () => {
    if (!newWsUrl) return;
    setIsCreating(true);
    try {
      const res = await fetch("/api/workspace/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWsName, repoUrl: newWsUrl }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to create workspace" }));
        console.error("Workspace create error:", err.error);
        return;
      }
      const data = await res.json();
      if (data.id) {
        setWorkspaces([data, ...workspaces]);
        onSelectWorkspace(data.id);
        setIsDialogOpen(false);
        setNewWsName("");
        setNewWsUrl("");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsCreating(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this workspace and all its indexed embeddings?")) {
      return;
    }

    try {
      const res = await fetch(`/api/workspace/${id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to delete workspace" }));
        console.error("Workspace delete error:", err.error);
        alert(`Error: ${err.error}`);
        return;
      }

      const updated = workspaces.filter((ws) => ws.id !== id);
      setWorkspaces(updated);

      if (id === activeWorkspaceId) {
        if (updated.length > 0) {
          onSelectWorkspace(updated[0].id);
        } else {
          onSelectWorkspace("");
        }
      }
    } catch (err) {
      console.error("Failed to delete workspace:", err);
      alert("Failed to delete workspace.");
    }
  };

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="AskRepo">
              <Sparkles className="size-4 text-primary" />
              <span className="font-semibold text-lg tracking-tight">AskRepo</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger render={
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="New Workspace">
                  <Plus className="size-4" />
                  <span>Create Workspace</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            } />
            <DialogContent className="sm:max-w-md border border-border bg-card rounded-md shadow-2xl p-6">
              <DialogHeader className="space-y-1">
                <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Link a Repository</DialogTitle>
                <p className="text-xs text-muted-foreground">
                  Provide a public GitHub repository URL to index and analyze your codebase.
                </p>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Workspace Name</label>
                  <Input 
                    placeholder="e.g. My Feature Branch" 
                    value={newWsName} 
                    onChange={e => setNewWsName(e.target.value)} 
                    className="bg-background border border-border focus:ring-1 focus:ring-ring focus:border-ring rounded-md h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">GitHub URL</label>
                  <Input 
                    placeholder="https://github.com/owner/repo" 
                    value={newWsUrl} 
                    onChange={e => setNewWsUrl(e.target.value)} 
                    className="bg-background border border-border focus:ring-1 focus:ring-ring focus:border-ring rounded-md h-9 text-xs"
                  />
                </div>
                <Button 
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/95 transition-all text-xs font-semibold h-9 rounded-md mt-2 shadow-sm cursor-pointer" 
                  onClick={handleCreate} 
                  disabled={isCreating || !newWsUrl}
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="animate-spin mr-2 size-3.5" />
                      Creating Index...
                    </>
                  ) : (
                    "Start Indexing"
                  )}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspaces</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {workspaces.map((ws) => (
                <SidebarMenuItem key={ws.id}>
                  <SidebarMenuButton
                    isActive={ws.id === activeWorkspaceId}
                    onClick={() => onSelectWorkspace(ws.id)}
                    tooltip={ws.name}
                    className={`transition-all duration-100 ease-out border h-9 rounded-md text-xs font-medium cursor-pointer ${
                      ws.id === activeWorkspaceId
                        ? "border-primary/30 bg-sidebar-accent text-sidebar-accent-foreground shadow-xs font-semibold"
                        : "border-transparent hover:border-border hover:bg-sidebar-accent/50"
                    }`}
                  >
                    {ws.status === "indexing" ? (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    ) : (
                      <MessageSquare className="size-3.5" />
                    )}
                    <span className="truncate">{ws.name}</span>
                    {ws.status === "indexing" && (
                      <span className="ml-auto text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-sm uppercase font-bold tracking-wider animate-pulse">
                        Indexing
                      </span>
                    )}
                  </SidebarMenuButton>
                  <SidebarMenuAction 
                    onClick={(e) => handleDelete(ws.id, e)}
                    className="opacity-0 group-hover/menu-item:opacity-100 transition-opacity hover:text-destructive cursor-pointer flex items-center justify-center"
                    showOnHover
                  >
                    <Trash2 className="size-3.5" />
                    <span className="sr-only">Delete</span>
                  </SidebarMenuAction>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Settings">
              <Settings2 className="size-4" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
