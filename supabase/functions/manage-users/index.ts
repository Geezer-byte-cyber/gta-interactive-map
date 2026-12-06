
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function fail(message: string, status = 400) {
  return respond({ error: message }, status);
}

function validUsername(username: string) {
  return /^[A-Za-z0-9_]{3,24}$/.test(username);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return fail("Method not allowed", 405);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!url || !anonKey || !serviceKey) {
      console.error("Missing required function secrets");
      return fail("Server configuration is incomplete", 500);
    }

    let body: Record<string, unknown>;

    try {
      body = await req.json();
    } catch {
      return fail("Invalid request body");
    }

    const action = String(body.action || "");

    const admin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // PUBLIC USERNAME LOGIN
    if (action === "login") {
      const username = String(body.username || "").trim();
      const password = String(body.password || "");

      if (!validUsername(username) || !password) {
        return fail("Invalid username or password", 401);
      }

      const { data: profile, error: profileError } = await admin
        .from("user_profiles")
        .select("user_id")
        .eq("username", username)
        .maybeSingle();

      if (profileError || !profile) {
        console.error("Username lookup failed:", profileError?.message);
        return fail("Invalid username or password", 401);
      }

      const { data: authUser, error: authUserError } =
        await admin.auth.admin.getUserById(profile.user_id);

      const email = authUser?.user?.email;

      if (authUserError || !email) {
        console.error("Auth user lookup failed:", authUserError?.message);
        return fail("Invalid username or password", 401);
      }

      const loginClient = createClient(url, anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });

      const { data: loginData, error: loginError } =
        await loginClient.auth.signInWithPassword({ email, password });

      if (loginError || !loginData.session) {
        console.error("Login failed:", loginError?.message);
        return fail("Invalid username or password", 401);
      }

      return respond({
        success: true,
        session: loginData.session,
      });
    }

    // ALL ADMIN ACTIONS REQUIRE A VALID OWNER SESSION
    const authorization = req.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);

    if (!tokenMatch) {
      return fail("Not authorised", 401);
    }

    const accessToken = tokenMatch[1];

    const userClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // IMPORTANT: explicitly pass the incoming access token
    const { data: authData, error: authError } =
      await userClient.auth.getUser(accessToken);

    if (authError || !authData.user) {
      console.error("Token verification failed:", authError?.message);
      return fail("Not authorised", 401);
    }

    const { data: ownerProfile, error: ownerError } = await admin
      .from("user_profiles")
      .select("role")
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (ownerError) {
      console.error("Owner lookup failed:", ownerError.message);
      return fail("Could not verify account permissions", 500);
    }

    let canManageCustomers = ownerProfile?.role === "owner";
    let canViewOrdersDesk = ownerProfile?.role === "owner";
    if (ownerProfile?.role !== "owner" && ["createCustomer", "listOrderCustomers", "updateCustomerPassword", "updateCustomerCatalogueAccess"].includes(action)) {
      const { data: staffAccess, error: staffAccessError } = await admin
        .from("user_module_permissions").select("can_manage_customers, can_view_orders")
        .eq("user_id", authData.user.id).maybeSingle();
      if (staffAccessError) return fail("Could not verify customer-management permission", 500);
      canManageCustomers = staffAccess?.can_manage_customers === true;
      canViewOrdersDesk = staffAccess?.can_view_orders === true;
    }
    const customerActionAllowed = ownerProfile?.role === "owner" ||
      (action === "listOrderCustomers" ? canViewOrdersDesk : canManageCustomers);
    if (["createCustomer", "listOrderCustomers", "updateCustomerPassword", "updateCustomerCatalogueAccess"].includes(action) && !customerActionAllowed) {
      return fail("Only staff with the required customer-management permission can perform this action", 403);
    }

    if (action === "createCustomer" || action === "listOrderCustomers" || action === "updateCustomerPassword" || action === "updateCustomerCatalogueAccess") {
      if (action === "updateCustomerCatalogueAccess") {
        const userId = String(body.userId || "");
        const canViewCatalogue = body.canViewCatalogue === true;
        const requested = Array.isArray(body.categoryIds) ? body.categoryIds.map(String) : [];
        const { data: target, error: targetError } = await admin.from("user_profiles")
          .select("account_type, role").eq("user_id", userId).maybeSingle();
        if (targetError || !target || target.role === "owner" || target.account_type !== "customer") return fail("Customer account not found", 404);
        const { data: categories, error: categoriesError } = await admin.from("catalogue_categories").select("id");
        if (categoriesError) return fail("Could not load catalogue categories", 500);
        const validIds = new Set((categories || []).map(item => item.id));
        if (requested.some(id => !validIds.has(id))) return fail("One of the selected catalogue categories is invalid");
        const { error: moduleError } = await admin.from("user_module_permissions")
          .upsert({ user_id: userId, can_view_catalogue: canViewCatalogue }, { onConflict: "user_id" });
        if (moduleError) return fail("Could not update Catalogue access", 500);
        const { error: clearError } = await admin.from("catalogue_category_permissions").delete().eq("user_id", userId);
        if (clearError) return fail("Could not update category access", 500);
        if (canViewCatalogue && requested.length) {
          const { error: insertError } = await admin.from("catalogue_category_permissions")
            .insert(requested.map(category_id => ({ user_id: userId, category_id, can_add: false, can_edit: false, can_delete: false })));
          if (insertError) return fail("Could not save category access", 500);
        }
        return respond({ success: true });
      }
      if (action === "updateCustomerPassword") {
        const userId = String(body.userId || "");
        const password = String(body.password || "");
        if (!userId) return fail("Missing customer account");
        if (password.length < 10) return fail("Password must be at least 10 characters");
        const { data: portalAccess, error: portalError } = await admin.from("user_module_permissions")
          .select("can_view_own_orders").eq("user_id", userId).maybeSingle();
        if (portalError || !portalAccess?.can_view_own_orders) return fail("That account does not have customer order access", 404);
        const { error: passwordError } = await admin.auth.admin.updateUserById(userId, { password });
        if (passwordError) return fail(passwordError.message);
        return respond({ success: true });
      }
      if (action === "listOrderCustomers") {
        const [{ data: profiles, error: profileListError }, { data: modules, error: moduleListError }, { data: categories, error: categoryListError }, { data: categoryRows, error: categoryRowsError }] = await Promise.all([
          admin.from("user_profiles").select("user_id, username, account_type").eq("account_type", "customer").order("username"),
          admin.from("user_module_permissions").select("user_id, can_view_own_orders, can_view_catalogue"),
          admin.from("catalogue_categories").select("id, name").order("name"),
          admin.from("catalogue_category_permissions").select("user_id, category_id"),
        ]);
        if (profileListError || moduleListError || categoryListError || categoryRowsError) return fail("Could not load customer accounts", 500);
        const customers = (profiles || []).map(item => {
          const module = (modules || []).find(row => row.user_id === item.user_id);
          const canViewOwnOrders = module?.can_view_own_orders === true;
          if (!canManageCustomers) return canViewOwnOrders ? { ...item, canViewOwnOrders: true } : null;
          const allowedIds = new Set((categoryRows || []).filter(row => row.user_id === item.user_id).map(row => row.category_id));
          return { ...item, canViewCatalogue: module?.can_view_catalogue === true, canViewOwnOrders, catalogueCategories: (categories || []).map(category => ({ ...category, canView: allowedIds.has(category.id) })) };
        }).filter(Boolean);
        return canManageCustomers
          ? respond({ catalogueCategories: categories || [], customers })
          : respond({ customers });
      }
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      if (!validUsername(username)) return fail("Username must be 3–24 characters: letters, numbers or underscores");
      if (password.length < 10) return fail("Password must be at least 10 characters");
      const email = `${Array.from(username).map(char => char.codePointAt(0)!.toString(16)).join("-")}@users.knoxmap.invalid`;
      const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (createError || !created.user) return fail(createError?.message || "Could not create customer account");
      const { error: profileError } = await admin.from("user_profiles").insert({
        user_id: created.user.id, username, role: "user", account_type: "customer"
      });
      if (profileError) { await admin.auth.admin.deleteUser(created.user.id); return fail(profileError.message); }
      const { error: moduleError } = await admin.from("user_module_permissions").insert({
        user_id: created.user.id, can_view_own_orders: body.enablePortal === true
      });
      if (moduleError) { await admin.auth.admin.deleteUser(created.user.id); return fail(moduleError.message); }
      return respond({ success: true, userId: created.user.id });
    }

    // CREATE USER
    if (action === "create") {
      const username = String(body.username || "").trim();
      const password = String(body.password || "");

      if (!validUsername(username)) {
        return fail(
          "Username must be 3–24 characters: letters, numbers or underscores"
        );
      }

      if (password.length < 10) {
        return fail("Password must be at least 10 characters");
      }

      const email = `${Array.from(username).map(char => char.codePointAt(0)!.toString(16)).join("-")}@users.knoxmap.invalid`;

      const { data: created, error: createError } =
        await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });

      if (createError || !created.user) {
        return fail(createError?.message || "Could not create account");
      }

      const { error: profileError } = await admin
        .from("user_profiles")
        .insert({
          user_id: created.user.id,
          username,
          role: "user",
          account_type: body.accountType === "customer" ? "customer" : "knox",
        });

      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id);
        return fail(profileError.message);
      }

      const { error: moduleError } = await admin
        .from("user_module_permissions")
        .insert({ user_id: created.user.id });
      if (moduleError) {
        await admin.auth.admin.deleteUser(created.user.id);
        return fail(moduleError.message);
      }

      return respond({ success: true, userId: created.user.id });
    }

    // LIST USERS, CATEGORIES AND PERMISSIONS
    if (action === "list") {
      const [profilesResult, categoriesResult, permissionsResult, moduleResult, catalogueCategoriesResult, cataloguePermissionsResult, storageAccessResult] =
        await Promise.all([
          admin
            .from("user_profiles")
            .select("user_id, username, role, account_type, created_at")
            .order("username"),
          admin
            .from("map_categories")
            .select("id, name, color")
            .order("name"),
          admin
            .from("user_category_permissions")
            .select("user_id, category_id, can_add, can_edit, can_delete"),
          admin
            .from("user_module_permissions")
            .select("user_id, can_view_map, can_view_crafting, can_add_recipes, can_edit_recipes, can_delete_recipes, can_view_hidden_recipes, can_view_recipe_library, can_view_orders, can_create_orders, can_edit_orders, can_delete_orders, can_manage_customers, can_view_own_orders, can_override_order_prices, can_view_catalogue, can_view_calculator, can_view_storages, can_add_storages, can_edit_storages, can_delete_storages, can_view_combat_zones, can_create_combat_zones, can_edit_combat_zones, can_delete_combat_zones, can_lock_combat_mode_only"),
          admin.from("catalogue_categories").select("id, name").order("name"),
          admin.from("catalogue_category_permissions").select("user_id, category_id, can_add, can_edit, can_delete"),
          admin.from("storage_user_access").select("user_id, storage_id"),
        ]);

      if (profilesResult.error) {
        console.error("Profiles query failed:", profilesResult.error.message);
        return fail("Could not load users", 500);
      }

      if (categoriesResult.error) {
        console.error("Categories query failed:", categoriesResult.error.message);
        return fail("Could not load categories", 500);
      }

      if (permissionsResult.error) {
        console.error("Permissions query failed:", permissionsResult.error.message);
        return fail("Could not load permissions", 500);
      }
      if (moduleResult.error) {
        console.error("Module permissions query failed:", moduleResult.error.message);
        return fail("Could not load section permissions", 500);
      }
      if (catalogueCategoriesResult.error || cataloguePermissionsResult.error || storageAccessResult.error) {
        console.error("Admin permissions query failed:", catalogueCategoriesResult.error?.message || cataloguePermissionsResult.error?.message || storageAccessResult.error?.message);
        return fail("Could not load catalogue permissions", 500);
      }

      const users = (profilesResult.data || []).map((profile) => ({
        ...profile,
        storageIds: (storageAccessResult.data || []).filter(row => row.user_id === profile.user_id).map(row => row.storage_id),
        moduleAccess: profile.role === "owner"
          ? { can_view_map: true, can_view_crafting: true, can_add_recipes: true, can_edit_recipes: true, can_delete_recipes: true, can_view_hidden_recipes: true, can_view_recipe_library: true, can_view_orders: true, can_create_orders: true, can_edit_orders: true, can_delete_orders: true, can_manage_customers: true, can_view_own_orders: true, can_override_order_prices: true, can_view_catalogue: true, can_view_calculator: true, can_view_storages: true, can_add_storages: true, can_edit_storages: true, can_delete_storages: true, can_view_combat_zones: true, can_create_combat_zones: true, can_edit_combat_zones: true, can_delete_combat_zones: true, can_lock_combat_mode_only: false }
          : ((moduleResult.data || []).find(item => item.user_id === profile.user_id) || { can_view_map: false, can_view_crafting: false, can_add_recipes: false, can_edit_recipes: false, can_delete_recipes: false, can_view_hidden_recipes: false, can_view_recipe_library: false, can_view_orders: false, can_create_orders: false, can_edit_orders: false, can_delete_orders: false, can_manage_customers: false, can_view_own_orders: false, can_override_order_prices: false, can_view_catalogue: false, can_view_calculator: false, can_view_storages: false, can_add_storages: false, can_edit_storages: false, can_delete_storages: false, can_view_combat_zones: false, can_create_combat_zones: false, can_edit_combat_zones: false, can_delete_combat_zones: false, can_lock_combat_mode_only: false }),
        cataloguePermissions: (catalogueCategoriesResult.data || []).map(category => {
          const permission = (cataloguePermissionsResult.data || []).find(item => item.user_id === profile.user_id && item.category_id === category.id);
          return {
            categoryId: category.id,
            categoryName: category.name,
            canView: profile.role === "owner" || (profile.account_type === "knox" && ((moduleResult.data || []).find(item => item.user_id === profile.user_id)?.can_view_catalogue === true)) || (profile.account_type === "customer" && !!permission),
            canAdd: profile.role === "owner" || !!permission?.can_add,
            canEdit: profile.role === "owner" || !!permission?.can_edit,
            canDelete: profile.role === "owner" || !!permission?.can_delete,
          };
        }),
        permissions: (categoriesResult.data || []).map((category) => {
          const permission = (permissionsResult.data || []).find(
            (item) =>
              item.user_id === profile.user_id &&
              item.category_id === category.id
          );

          const isOwner = profile.role === "owner";

          return {
            categoryId: category.id,
            categoryName: category.name,
            canView: isOwner || !!permission,
            canAdd: isOwner || !!permission?.can_add,
            canEdit: isOwner || !!permission?.can_edit,
            canDelete: isOwner || !!permission?.can_delete,
          };
        }),
      }));

      return respond({
        success: true,
        users,
        categories: categoriesResult.data || [],
        catalogueCategories: catalogueCategoriesResult.data || [],
      });
    }

    // UPDATE CATEGORY PERMISSIONS
    if (action === "updatePermissions") {
      const userId = String(body.userId || "");
      const permissions = Array.isArray(body.permissions)
        ? body.permissions as Array<Record<string, unknown>>
        : [];

      if (!userId) return fail("Missing user ID");

      const { data: target, error: targetError } = await admin
        .from("user_profiles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();

      if (targetError || !target) {
        return fail("User not found", 404);
      }

      if (target.role === "owner") {
        return fail("Owner permissions cannot be changed");
      }

      const { data: categories, error: categoriesError } = await admin
        .from("map_categories")
        .select("id");

      if (categoriesError) {
        return fail("Could not load categories", 500);
      }

      const validIds = new Set((categories || []).map((c) => c.id));
      const rows = [];

      for (const item of permissions) {
        const categoryId = String(item.categoryId || "");

        if (!validIds.has(categoryId)) {
          return fail("One of the selected categories is invalid");
        }

        const canView = item.canView === true;
        const canAdd = item.canAdd === true;
        const canEdit = item.canEdit === true;
        const canDelete = item.canDelete === true;

        if ((canAdd || canEdit || canDelete) && !canView) {
          return fail("Add, edit and delete permissions require view permission");
        }

        if (canView) {
          rows.push({
            user_id: userId,
            category_id: categoryId,
            can_add: canAdd,
            can_edit: canEdit,
            can_delete: canDelete,
          });
        }
      }

      const { error: deleteError } = await admin
        .from("user_category_permissions")
        .delete()
        .eq("user_id", userId);

      if (deleteError) {
        return fail("Could not update existing permissions", 500);
      }

      if (rows.length) {
        const { error: insertError } = await admin
          .from("user_category_permissions")
          .insert(rows);

        if (insertError) {
          return fail("Could not save permissions", 500);
        }
      }

      const requested = (body.moduleAccess && typeof body.moduleAccess === "object")
        ? body.moduleAccess as Record<string, unknown>
        : {};
      const isCustomerAccount = body.accountType === "customer";
      const canViewCrafting = !isCustomerAccount && requested.can_view_crafting === true;
      const moduleRow = {
        user_id: userId,
        can_view_map: requested.can_view_map === true,
        can_view_crafting: canViewCrafting,
        can_add_recipes: canViewCrafting && requested.can_add_recipes === true,
        can_edit_recipes: canViewCrafting && requested.can_edit_recipes === true,
        can_delete_recipes: canViewCrafting && requested.can_delete_recipes === true,
        can_view_hidden_recipes: canViewCrafting && requested.can_view_hidden_recipes === true,
        can_view_recipe_library: canViewCrafting && requested.can_view_recipe_library === true,
        can_view_orders: requested.can_view_orders === true,
        can_create_orders: requested.can_view_orders === true && requested.can_create_orders === true,
        can_edit_orders: requested.can_view_orders === true && requested.can_edit_orders === true,
        can_delete_orders: requested.can_view_orders === true && requested.can_delete_orders === true,
        can_manage_customers: requested.can_view_orders === true && requested.can_manage_customers === true,
        can_override_order_prices: requested.can_view_orders === true && requested.can_override_order_prices === true,
        can_view_own_orders: requested.can_view_own_orders === true,
        can_view_catalogue: requested.can_view_catalogue === true,
        can_view_calculator: requested.can_view_calculator === true,
        can_view_storages: !isCustomerAccount && requested.can_view_storages === true,
        can_add_storages: !isCustomerAccount && requested.can_view_storages === true && requested.can_add_storages === true,
        can_edit_storages: !isCustomerAccount && requested.can_view_storages === true && requested.can_edit_storages === true,
        can_delete_storages: !isCustomerAccount && requested.can_view_storages === true && requested.can_delete_storages === true,
        can_view_combat_zones: !isCustomerAccount && requested.can_view_combat_zones === true,
        can_create_combat_zones: !isCustomerAccount && requested.can_view_combat_zones === true && requested.can_create_combat_zones === true,
        can_edit_combat_zones: !isCustomerAccount && requested.can_view_combat_zones === true && requested.can_edit_combat_zones === true,
        can_delete_combat_zones: !isCustomerAccount && requested.can_view_combat_zones === true && requested.can_delete_combat_zones === true,
        can_lock_combat_mode_only: requested.can_lock_combat_mode_only === true,
      };
      const { error: moduleSaveError } = await admin
        .from("user_module_permissions")
        .upsert(moduleRow, { onConflict: "user_id" });
      if (moduleSaveError) {
        return fail("Could not save section permissions", 500);
      }
      const { data: catalogueCategories, error: catalogueCategoriesError } = await admin.from("catalogue_categories").select("id");
      if (catalogueCategoriesError) return fail("Could not validate catalogue categories", 500);
      const validCatalogueIds = new Set((catalogueCategories || []).map(c => c.id));
      const catalogueRows = [];
      const requestedCatalogue = Array.isArray(body.cataloguePermissions)
        ? body.cataloguePermissions as Array<Record<string, unknown>>
        : [];
      for (const item of requestedCatalogue) {
        const categoryId = String(item.categoryId || "");
        if (!validCatalogueIds.has(categoryId)) return fail("One of the selected catalogue categories is invalid");
        const canView = isCustomerAccount && item.canView === true;
        const canAdd = !isCustomerAccount && item.canAdd === true;
        const canEdit = !isCustomerAccount && item.canEdit === true;
        const canDelete = !isCustomerAccount && item.canDelete === true;
        if (canView || canAdd || canEdit || canDelete) {
          catalogueRows.push({ user_id: userId, category_id: categoryId, can_add: canAdd, can_edit: canEdit, can_delete: canDelete });
        }
      }
      const { error: clearCatalogueError } = await admin.from("catalogue_category_permissions").delete().eq("user_id", userId);
      if (clearCatalogueError) return fail("Could not clear catalogue category permissions", 500);
      if (catalogueRows.length) {
        const { error: insertCatalogueError } = await admin.from("catalogue_category_permissions").insert(catalogueRows);
        if (insertCatalogueError) return fail("Could not save catalogue category permissions", 500);
      }
      const accountType = body.accountType === "customer" ? "customer" : "knox";
      const { error: accountTypeError } = await admin.from("user_profiles")
        .update({ account_type: accountType }).eq("user_id", userId);
      if (accountTypeError) return fail("Permissions saved, but account marker could not be updated", 500);
      return respond({ success: true });
    }

    // CHANGE USERNAME (OWNER ONLY)
    if (action === "updateUsername") {
      if (ownerProfile?.role !== "owner") {
        return fail("Only the owner can change usernames", 403);
      }

      const userId = String(body.userId || "");
      const username = String(body.username || "").trim();

      if (!userId) return fail("Missing user ID");
      if (!validUsername(username)) {
        return fail("Username must be 3–24 characters: letters, numbers or underscores");
      }

      const { data: target, error: targetError } = await admin
        .from("user_profiles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();

      if (targetError || !target) return fail("User not found", 404);
      if (target.role === "owner") return fail("The owner username cannot be changed here");

      const { data: existing, error: existingError } = await admin
        .from("user_profiles")
        .select("user_id")
        .eq("username", username)
        .maybeSingle();

      if (existingError) return fail("Could not check username availability", 500);
      if (existing && existing.user_id !== userId) {
        return fail("That username is already in use");
      }

      const { error: updateError } = await admin
        .from("user_profiles")
        .update({ username })
        .eq("user_id", userId);

      if (updateError) return fail(updateError.message);
      return respond({ success: true });
    }

    // CHANGE USER PASSWORD
    if (action === "updatePassword") {
      const userId = String(body.userId || "");
      const password = String(body.password || "");

      if (!userId) return fail("Missing user ID");

      if (password.length < 10) {
        return fail("Password must be at least 10 characters");
      }

      const { data: target, error: targetError } = await admin
        .from("user_profiles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();

      if (targetError || !target) {
        return fail("User not found", 404);
      }

      if (target.role === "owner") {
        return fail("The owner password cannot be changed here");
      }

      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
      });

      if (error) return fail(error.message);

      return respond({ success: true });
    }

    // DELETE USER
    if (action === "delete") {
      const userId = String(body.userId || "");

      if (!userId || userId === authData.user.id) {
        return fail("You cannot delete your own owner account");
      }

      const { data: target, error: targetError } = await admin
        .from("user_profiles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();

      if (targetError || !target) {
        return fail("User not found", 404);
      }

      if (target.role === "owner") {
        return fail("The owner account cannot be deleted");
      }

      const { error } = await admin.auth.admin.deleteUser(userId);

      if (error) return fail(error.message);

      return respond({ success: true });
    }

    return fail("Unknown action");
  } catch (error) {
    console.error(
      "manage-users unexpected error:",
      error instanceof Error ? error.message : String(error)
    );

    return fail("An unexpected server error occurred", 500);
  }
});
