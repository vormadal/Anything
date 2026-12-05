using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Anything.Database.Migrations
{
    /// <inheritdoc />
    public partial class Auto_20261205191710 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The shared scope (ShoppingListId IS NULL) was removed. Its rows are
            // deleted, not migrated, before the column becomes required.
            migrationBuilder.Sql("DELETE FROM \"ShoppingListRecommendations\" WHERE \"ShoppingListId\" IS NULL;");

            migrationBuilder.DropIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_Name_Shared",
                table: "ShoppingListRecommendations");

            migrationBuilder.DropIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_ShoppingListId_Name",
                table: "ShoppingListRecommendations");

            migrationBuilder.AlterColumn<int>(
                name: "ShoppingListId",
                table: "ShoppingListRecommendations",
                type: "integer",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "integer",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_ShoppingListId_Name",
                table: "ShoppingListRecommendations",
                columns: new[] { "HouseholdId", "ShoppingListId", "Name" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_ShoppingListId_Name",
                table: "ShoppingListRecommendations");

            migrationBuilder.AlterColumn<int>(
                name: "ShoppingListId",
                table: "ShoppingListRecommendations",
                type: "integer",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "integer");

            migrationBuilder.CreateIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_Name_Shared",
                table: "ShoppingListRecommendations",
                columns: new[] { "HouseholdId", "Name" },
                unique: true,
                filter: "\"ShoppingListId\" IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_ShoppingListRecommendations_HouseholdId_ShoppingListId_Name",
                table: "ShoppingListRecommendations",
                columns: new[] { "HouseholdId", "ShoppingListId", "Name" },
                unique: true,
                filter: "\"ShoppingListId\" IS NOT NULL");
        }
    }
}
